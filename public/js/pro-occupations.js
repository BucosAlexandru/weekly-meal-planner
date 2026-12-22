// public/js/pro-occupations.js — Pro V3 extended: what the professional sees
// about their occupations (choosing them, the evidence for each, the state of
// every verification). Pure functions: data → HTML / form → request body;
// the controller is in account.js, tested in
// tests/account/pro-occupations-ui.test.mjs. The server (api/pro-occupations.js)
// and the database decide; every check here only gives an earlier message.
import { occT, occHas } from './pro-occupations-strings.js';

export const OCC_ENDPOINT = '/api/pro-occupations';
export const FAMILIES = Object.freeze({ nutrition: ['nutrition', 'clinical'], movement: ['fitness', 'sport', 'wellness', 'rehab'] });
export const CRED_KINDS = Object.freeze(['registration', 'degree', 'certificate', 'licence', 'other']);
export const EXPIRY_NOTICE_DAYS = 30;

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const lc = L => (L === 'ro' ? 'ro-RO' : L);

/** Error code of the server → text key (null: not one of ours). */
const ERR = {
  occupation_required: 'e_occupation_required', too_many_occupations: 'e_too_many_occupations',
  unknown_occupation: 'e_not_available', not_in_pilot: 'e_not_available', country_not_open: 'e_not_available', invalid_specialization: 'e_not_available', specialization_blocked: 'e_not_available',
  other_sport_required: 'e_other_sport_required', credential_no_required: 'e_credential_no_required', invalid_dates: 'e_invalid_dates', evidence_expired: 'e_evidence_expired',
  document_required: 'e_document_required', document_not_own: 'e_document_required', evidence_required: 'e_evidence_required',
  profile_submitted: 'e_locked', locked: 'e_locked', occupation_decided: 'e_occupation_decided', evidence_decided: 'e_evidence_decided',
  status_changed: 'e_status_changed', confirm_required: 'e_status_changed', not_found: 'e_status_changed', already_added: 'e_already_added', too_many_credentials: 'e_too_many_credentials', in_use: 'e_in_use',
  missing_field: 'e_check_fields', invalid_field: 'e_check_fields', unknown_field: 'e_check_fields', occupations_not_verified: 'canNone', category_not_allowed: 'e_category_not_allowed',
};
export const occErrorKey = code => ERR[code] || null;

export const occName = (L, code) => (occHas(`o_${code}`) ? occT(L, `o_${code}`) : String(code || ''));
export const specName = (L, code, other) => (code === 'other_sport' && other ? `${occT(L, 's_other_sport')}: ${other}` : occHas(`s_${code}`) ? occT(L, `s_${code}`) : String(code || ''));
export function countryName(L, code) {
  try { return new Intl.DisplayNames([lc(L)], { type: 'region' }).of(code) || code; } catch (_) { return String(code || ''); }
}
export function occDate(L, iso) {
  if (!iso) return '—';
  try { return new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T12:00:00` : iso).toLocaleDateString(lc(L), { day: 'numeric', month: 'long', year: 'numeric' }); } catch (_) { return String(iso).slice(0, 10); }
}
export const occList = (L, items) => { try { return new Intl.ListFormat(lc(L), { style: 'narrow', type: 'conjunction' }).format(items); } catch (_) { return items.join(', '); } };

/** The state to show: an expired verification is not "verified". */
const FIXED = ['verified', 'suspended'];
export const shownStatus = o => (o.status === 'verified' && o.expired ? 'expired' : o.status);
export const expiresSoon = (o, now = Date.now()) => o.status === 'verified' && !o.expired && !!o.reverify_by && Date.parse(o.reverify_by) - now < EXPIRY_NOTICE_DAYS * 86400000;

/** Short notices for the account box, from the server's counters (GET /api/account `occSummary`). */
export function noticeLines(L, s) {
  if (!s) return [];
  return [['suspended', 'nSuspended'], ['rejected', 'nRejected'], ['expiring', 'nExpiring'], ['declared', 'nDeclared'], ['pending', 'nPending']]
    .filter(([k]) => s[k] > 0).map(([k, key]) => occT(L, key, { n: s[k] }));
}

const opt = (v, label, on) => `<option value="${esc(v)}"${on ? ' selected' : ''}>${esc(label)}</option>`;
const badge = (L, o) => { const s = shownStatus(o); return `<span class="occ-badge occ-badge--${esc(s)}">${esc(occT(L, `st_${s}`))}</span>`; };
const msg = (L, key) => (key ? `<p class="pr-msg pr-msg--err" role="alert">${esc(occT(L, key))}</p>` : '');
const act = (L, name, id, key, { cls = 'pr-link', busy = false, extra = '' } = {}) =>
  `<button type="button" class="${cls}" id="occ-${name}-${esc(id)}" data-acct-act="occ-${name}" data-id="${esc(id)}"${extra}${busy ? ' disabled' : ''}>${esc(occT(L, key))}</button>`;

function specFields(L, code, catalog, chosen, other, idp) {
  const open = (catalog.specializations || []).filter(s => s.applies_to.includes(code));
  if (!open.length) return '';
  const on = new Set(chosen || []);
  return `<fieldset class="acct-chips occ-specs"><legend>${esc(occT(L, 'specs'))}</legend>`
    + open.map(s => `<label class="acct-chip"><input type="checkbox" name="spec:${esc(code)}" value="${esc(s.code)}"${on.has(s.code) ? ' checked' : ''}${s.code === 'other_sport' ? ` data-occ-other="${esc(idp)}"` : ''}> ${esc(specName(L, s.code))}</label>`).join('')
    + `</fieldset>`
    + (open.some(s => s.code === 'other_sport')
      ? `<div class="acct-field" id="${esc(idp)}-ow"${on.has('other_sport') ? '' : ' hidden'}><label for="${esc(idp)}-o">${esc(occT(L, 'otherSport'))}</label><input id="${esc(idp)}-o" name="other:${esc(code)}" class="access-input" maxlength="60" value="${esc(other || '')}"></div>` : '');
}
const specsFrom = (fd, code) => {
  const list = fd.getAll(`spec:${code}`).map(String);
  const other = list.includes('other_sport') ? String(fd.get(`other:${code}`) || '').trim() : '';
  return { specializations: list, ...(other ? { other_sport: other } : {}) };
};

// ── choosing (Pro sign-up, step 1) ──────────────────────────────────────────
/** Everything the person practises, in two families; `items` = what is ticked now. */
export function pickerHtml(L, view, items) {
  const cat = view.catalog;
  // already verified or suspended: shown ticked and locked (they change one by one,
  // in "Your occupations"), whatever the form says
  const fixed = new Map(view.occupations.filter(o => FIXED.includes(o.status)).map(o => [o.occupation, o]));
  const by = new Map((items || []).filter(i => !fixed.has(i.occupation)).map(i => [i.occupation, i]));
  const n = by.size + cat.occupations.filter(o => fixed.has(o.code)).length;
  const country = [...by.values()][0]?.country || cat.countries[0] || '';
  const occBlock = o => {
    const f = fixed.get(o.code);
    if (f) {
      return `<div class="occ-opt"><label class="acct-check"><input type="checkbox" id="occ-c-${esc(o.code)}" data-occ-fixed checked disabled> <span>${esc(occName(L, o.code))} <span class="occ-badge occ-badge--${esc(shownStatus(f))}">${esc(occT(L, `st_${shownStatus(f)}`))}</span></span></label>`
        + `<input type="hidden" name="occ" value="${esc(o.code)}"><input type="hidden" name="country:${esc(o.code)}" value="${esc(f.country)}"></div>`;
    }
    const it = by.get(o.code);
    const specs = specFields(L, o.code, cat, it?.specializations, it?.other_sport, `occ-p-${o.code}`);
    return `<div class="occ-opt"><label class="acct-check"><input type="checkbox" name="occ" value="${esc(o.code)}" id="occ-c-${esc(o.code)}"${it ? ' checked' : ''}> <span>${esc(occName(L, o.code))}`
      + (o.title_kind === 'commercial' ? `<small class="occ-kind">${esc(occT(L, 'commercial'))}</small>` : '') + `</span></label>`
      + (specs ? `<div class="occ-more" data-occ-more="${esc(o.code)}"${it ? '' : ' hidden'}>${specs}</div>` : '') + `</div>`;
  };
  const fam = Object.entries(FAMILIES).map(([f, domains]) => {
    const inFam = domains.map(d => [d, cat.occupations.filter(o => o.domain === d)]).filter(([, l]) => l.length);
    if (!inFam.length) return '';
    const open = inFam.some(([, l]) => l.some(o => by.has(o.code) || fixed.has(o.code)));
    return `<details class="occ-fam"${open || !n ? ' open' : ''}><summary>${esc(occT(L, `fam_${f}`))}</summary>`
      + inFam.map(([d, l]) => `<fieldset class="occ-dom"><legend>${esc(occT(L, `dom_${d}`))}</legend>${l.map(occBlock).join('')}</fieldset>`).join('') + `</details>`;
  }).join('');
  return `<p class="occ-count" data-occ-count aria-live="polite">${esc(occT(L, 'chosen', { n, m: view.max }))}</p>${fam}`
    + (cat.countries.length > 1
      ? `<div class="acct-field"><label for="occ-country">${esc(occT(L, 'country'))}</label><select id="occ-country" name="country" class="access-input">${cat.countries.map(c => opt(c, countryName(L, c), c === country)).join('')}</select></div>`
      : `<p class="pr-small">${esc(occT(L, 'country'))}: <b>${esc(countryName(L, country))}</b></p><input type="hidden" name="country" value="${esc(country)}">`);
}
/** The picker form → the `items` of POST declare. */
export function declareFrom(fd, only = null) {
  if (only) return [{ occupation: only, ...specsFrom(fd, only) }];
  const country = String(fd.get('country') || '');
  return [...new Set(fd.getAll('occ').map(String))].map(occupation => ({ occupation, country: String(fd.get(`country:${occupation}`) || country), ...specsFrom(fd, occupation) }));
}
/** Early check of the list; a text key or null. */
export function checkItems(items, max = 5) {
  if (!items.length) return 'e_occupation_required';
  if (items.length > max) return 'e_too_many_occupations';
  if (items.some(i => i.specializations.includes('other_sport') && String(i.other_sport || '').length < 2)) return 'e_other_sport_required';
  return null;
}
/** What is already declared, as picker items. */
export const itemsFrom = view => (view.occupations || []).filter(o => ['declared', 'pending', 'rejected'].includes(o.status) && view.catalog.occupations.some(c => c.code === o.occupation))
  .map(o => ({ occupation: o.occupation, country: o.country, specializations: o.specializations, other_sport: o.other_sport }));

// ── evidence ────────────────────────────────────────────────────────────────
const locked = o => ['pending', 'suspended'].includes(o.status);
/** Evidence that can support a request (the server's rule). */
export const evidenceOk = (o, today = new Date().toISOString().slice(0, 10)) => (o.credentials || []).some(c => c.status !== 'rejected' && c.document_id !== null && (!c.valid_until || c.valid_until > today));

function credRow(L, o, c, docs, busy) {
  const doc = docs.find(d => d.id === c.document_id);
  const bits = [c.issuer, c.credential_no, c.valid_until ? occT(L, 'evUntil', { date: occDate(L, c.valid_until) }) : ''].filter(Boolean);
  return `<li><span class="occ-cred"><b>${esc(occT(L, `kind_${c.kind}`))}</b> <span class="occ-ev occ-ev--${esc(c.status)}">${esc(occT(L, `ev_${c.status}`))}</span><br><span dir="auto">${esc(bits.join(' · '))}</span>`
    + (doc ? `<br><span class="pr-small" dir="auto">${esc(doc.name)}</span>` : '')
    + (c.status === 'rejected' && c.reason ? `<br><span class="occ-reason" dir="auto">${esc(occT(L, 'reason', { reason: c.reason }))}</span>` : '') + `</span>`
    + (c.status === 'pending' && !locked(o) ? `<button type="button" class="pr-link" id="occ-cred-remove-${esc(c.id)}" data-acct-act="occ-cred-remove" data-id="${esc(c.id)}" data-occ="${esc(o.id)}"${busy ? ' disabled' : ''}>${esc(occT(L, 'evRemove'))}</button>` : '') + `</li>`;
}
function credForm(L, o, view, st) {
  const d = st.drafts?.[o.id] || {};
  const id = k => `occ-${k}-${o.id}`;
  const f = (k, key, attrs = '', type = 'text') => `<div class="acct-field"><label for="${esc(id(k))}">${esc(occT(L, key))}</label><input id="${esc(id(k))}" name="${k}" type="${type}" class="access-input"${attrs} value="${esc(d[k] || '')}"></div>`;
  const busy = st.busy || st.docBusy;
  return `<form class="occ-form" data-acct-form="cred" data-id="${esc(o.id)}" novalidate>`
    + `<div class="acct-field"><label for="${esc(id('document_id'))}">${esc(occT(L, 'evDoc'))}</label><select id="${esc(id('document_id'))}" name="document_id" class="access-input">${opt('', occT(L, 'evPick'), !d.document_id)}${view.documents.map(x => opt(x.id, x.name, String(d.document_id || '') === String(x.id))).join('')}</select></div>`
    + `<label class="btn btn-verify acct-docs-add${st.docBusy ? ' is-busy' : ''}">${esc(st.docBusy ? st.uploading : occT(L, 'evUpload'))}<input type="file" class="pr-sr" data-acct-file data-occ="${esc(o.id)}" id="${esc(id('file'))}" accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png"${busy ? ' disabled' : ''}></label><p class="pr-small">${esc(st.docsHint || '')}</p>${st.docError || ''}`
    + `<div class="acct-field"><label for="${esc(id('kind'))}">${esc(occT(L, 'evKind'))}</label><select id="${esc(id('kind'))}" name="kind" class="access-input">${CRED_KINDS.map(k => opt(k, occT(L, `kind_${k}`), (d.kind || 'certificate') === k)).join('')}</select></div>`
    + f('issuer', 'evIssuer', ' maxlength="160"') + f('credential_no', 'evNo', ' maxlength="60" dir="ltr"')
    + `<div class="acct-row">${f('issued_on', 'evIssued', '', 'date')}${f('valid_until', 'evValid', '', 'date')}</div>`
    + `${st.errorAt === o.id ? msg(L, st.error) : ''}<div class="acct-nav"><button type="button" class="pr-link" data-acct-act="occ-cancel">${esc(occT(L, 'cancel'))}</button><button type="submit" class="btn btn-verify"${busy ? ' disabled' : ''}>${esc(occT(L, 'evSave'))}</button></div></form>`;
}
/** The evidence form → the body of POST cred_add. */
export function credFrom(id, fd) {
  const g = k => String(fd.get(k) || '').trim();
  const b = { action: 'cred_add', id, kind: g('kind'), issuer: g('issuer'), document_id: Number(g('document_id')) || null };
  for (const k of ['credential_no', 'issued_on', 'valid_until']) if (g(k)) b[k] = g(k);
  return b;
}
export function checkCred(b, today = new Date().toISOString().slice(0, 10)) {
  if (!b.document_id) return 'e_document_required';
  if (b.issuer.length < 2) return 'e_check_fields';
  if (b.kind === 'registration' && !b.credential_no) return 'e_credential_no_required';
  if ((b.issued_on && b.issued_on > today) || (b.issued_on && b.valid_until && b.valid_until < b.issued_on)) return 'e_invalid_dates';
  if (b.valid_until && b.valid_until <= today) return 'e_evidence_expired';
  return null;
}
function evidenceHtml(L, o, view, st) {
  const creds = o.credentials || [];
  const canAdd = !locked(o) && creds.filter(c => c.status === 'pending').length < view.maxCredentials;
  return `<h4 class="occ-evt">${esc(occT(L, 'evShort'))}</h4>`
    + (creds.length ? `<ul class="occ-creds">${creds.map(c => credRow(L, o, c, view.documents, st.busy)).join('')}</ul>` : `<p class="pr-small">${esc(occT(L, 'evNone'))}</p>`)
    + (canAdd ? (st.open === `cred:${o.id}` ? credForm(L, o, view, st) : act(L, 'cred', o.id, 'evAdd', { cls: 'btn occ-btn', busy: st.busy })) : '');
}

// ── the list of occupations ─────────────────────────────────────────────────
function occCard(L, o, view, st, signup) {
  const s = shownStatus(o);
  const specs = (o.specializations || []).map(x => specName(L, x, o.other_sport));
  const sent = !['draft', 'rejected'].includes(view.profile.status);
  let notes = '';
  if (o.reason && ['rejected', 'suspended'].includes(s)) notes += `<p class="occ-reason" dir="auto">${esc(occT(L, 'reason', { reason: o.reason }))}</p>`;
  if (s === 'rejected') notes += `<p class="pr-small">${esc(occT(L, 'rejectedNote'))}</p>`;
  if (s === 'suspended') notes += `<p class="pr-small">${esc(occT(L, 'suspendedNote'))}</p>`;
  if (s === 'expired') notes += `<p class="pr-small">${esc(occT(L, 'expiredNote'))}</p>`;
  if (s === 'verified') notes += `<p class="pr-small">${esc(occT(L, `tier_${o.granted_tier}`))} · ${esc(occT(L, 'verifiedUntil', { date: occDate(L, o.reverify_by) }))}</p>` + (expiresSoon(o, st.now) ? `<p class="occ-warn">${esc(occT(L, 'renewNote'))}</p>` : '');
  const id = o.id;
  let edit = '';
  if (st.open === `edit:${id}`) {
    edit = `<form class="occ-form" data-acct-form="specs" data-id="${esc(id)}" data-code="${esc(o.occupation)}" novalidate>${specFields(L, o.occupation, view.catalog, (st.specs?.id === id ? st.specs : o).specializations, (st.specs?.id === id ? st.specs : o).other_sport, `occ-e-${id}`)}`
      + (o.status === 'verified' ? `<p class="occ-warn">${esc(occT(L, 'editWarn'))}</p>` : '') + (st.errorAt === id ? msg(L, st.error) : '')
      + `<div class="acct-nav"><button type="button" class="pr-link" data-acct-act="occ-cancel">${esc(occT(L, 'cancel'))}</button><button type="submit" class="btn btn-verify"${st.busy ? ' disabled' : ''}>${esc(occT(L, o.status === 'verified' ? 'editYes' : 'save'))}</button></div></form>`;
  } else if (st.open === `remove:${id}`) {
    edit = `<div class="occ-ask" role="alertdialog" aria-labelledby="occ-q-${esc(id)}"><p id="occ-q-${esc(id)}">${esc(occT(L, 'removeAsk'))}</p>${act(L, 'remove-yes', id, 'remove', { cls: 'btn btn-danger', busy: st.busy })} <button type="button" class="pr-link" data-acct-act="occ-cancel">${esc(occT(L, 'cancel'))}</button></div>`;
  }
  const canEdit = ['declared', 'rejected', 'verified'].includes(o.status) && (view.catalog.specializations || []).some(x => x.applies_to.includes(o.occupation));
  const actions = signup ? '' : [
    sent && ['declared', 'rejected'].includes(o.status) ? act(L, 'submit', id, 'submit', { cls: 'btn btn-verify', busy: st.busy }) : '',
    o.status === 'pending' && sent ? act(L, 'withdraw', id, 'withdraw', { busy: st.busy }) : '',
    canEdit ? act(L, 'edit', id, 'editSpecs', { busy: st.busy }) : '',
    ['declared', 'pending'].includes(o.status) && !o.decided && view.occupations.length > 1 ? act(L, 'remove', id, 'remove', { busy: st.busy }) : '',
  ].join('');
  return `<li class="occ-card" id="occ-card-${esc(id)}" tabindex="-1"><h3>${esc(occName(L, o.occupation))} ${badge(L, o)}</h3>`
    + `<p class="pr-small" dir="auto">${esc([countryName(L, o.country), ...specs].join(' · '))}</p>${notes}${evidenceHtml(L, o, view, st)}${edit}`
    + (st.errorAt === id && !String(st.open || '').endsWith(id) ? msg(L, st.error) : '')
    + (actions ? `<div class="occ-acts">${actions}</div>` : '') + `</li>`;
}

/** What the verified occupations allow (the union, decided by the server). */
export function allowsHtml(L, allows, { title = 'canTitle', note = true, none = 'canNone' } = {}) {
  const a = allows || [];
  return `<section class="occ-can"><h3 class="acct-sub">${esc(occT(L, title))}</h3>`
    + (a.length ? `<ul>${a.map(c => `<li>${esc(occT(L, `can_${c}`))}</li>`).join('')}</ul>${note && !a.includes('targets') ? `<p class="pr-small">${esc(occT(L, 'generalNote'))}</p>` : ''}` : `<p class="pr-small">${esc(occT(L, none))}</p>`) + `</section>`;
}

/** Sign-up step 3: the evidence of every occupation about to be sent. */
export function signupEvidenceHtml(L, view, st) {
  const list = view.occupations.filter(o => ['declared', 'rejected'].includes(o.status));
  return `<section aria-labelledby="acct-dlg-title"><p class="pr-small">${esc(occT(L, 'evLead'))}</p><ul class="occ-list">${list.map(o => occCard(L, o, view, st, true)).join('')}</ul></section>`;
}

/** The whole "Your occupations" screen (after sign-up). */
export function manageHtml(L, view, st) {
  const used = new Set(view.occupations.map(o => `${o.occupation}/${o.country}`));
  const free = view.catalog.countries.flatMap(c => view.catalog.occupations.filter(o => !used.has(`${o.code}/${c}`)).map(o => ({ code: o.code, c })));
  const many = view.catalog.countries.length > 1;
  const add = !view.canAdd || !free.length ? ''
    : st.open === 'add'
      ? `<form class="occ-form" data-acct-form="occ-add" novalidate><div class="acct-field"><label for="occ-add-sel">${esc(occT(L, 'addPick'))}</label><select id="occ-add-sel" name="pick" class="access-input">${opt('', occT(L, 'addPick'), true)}${free.map(x => opt(`${x.code}/${x.c}`, occName(L, x.code) + (many ? ` (${countryName(L, x.c)})` : ''), false)).join('')}</select></div>`
        + (!view.occupations.length && view.allows?.length ? `<p class="occ-warn">${esc(occT(L, 'firstWarn'))}</p>` : '')
        + (st.errorAt === 'add' ? msg(L, st.error) : '') + `<div class="acct-nav"><button type="button" class="pr-link" data-acct-act="occ-cancel">${esc(occT(L, 'cancel'))}</button><button type="submit" class="btn btn-verify"${st.busy ? ' disabled' : ''}>${esc(occT(L, 'add'))}</button></div></form>`
      : act(L, 'open-add', 'x', 'addOcc', { cls: 'btn occ-btn', busy: st.busy });
  return `<p class="acct-lead">${esc(occT(L, 'occLead'))}</p>`
    + (st.notice ? `<p class="pr-msg pr-msg--ok" role="status">${esc(occT(L, st.notice))}</p>` : '')
    + (st.error && !st.errorAt ? msg(L, st.error) : '')
    // an occupation is verified but the person's profile is not yet: say what is still missing
    + allowsHtml(L, view.allows, { none: view.occupations.some(o => shownStatus(o) === 'verified') ? 'canWait' : 'canNone' }) + `<p class="pr-small">${esc(occT(L, 'evLead'))}</p>`
    + `<ul class="occ-list">${view.occupations.map(o => occCard(L, o, view, st, false)).join('')}</ul>${add}`;
}

// ── the card shown to clients (and to the professional about themselves) ────
/** The occupations to present as verified: none while the profile's own
 *  verification does not hold (still_verified false), even if an occupation's
 *  date is still good, so the card never contradicts the "not valid now" notice. */
export const shownOccs = p => (Array.isArray(p?.occupations) ? (p.still_verified === false ? [] : p.occupations) : null);
export function verifiedOccsHtml(L, p) {
  const occs = shownOccs(p);
  if (!Array.isArray(occs)) return '';
  const items = occs.map(o => {
    const sp = (o.specializations || []).filter(x => x !== 'other_sport').map(x => specName(L, x));
    const how = o.title_kind === 'commercial' || o.practice_right === 'not_applicable' ? `${occT(L, 'cardDocs')} · ${occT(L, 'commercial')}`
      : o.practice_right === 'confirmed' ? occT(L, 'cardRegister', { name: [o.register_name, o.register_no].filter(Boolean).join(', ') }) : occT(L, 'cardDocs');
    return `<li><b>${esc(occName(L, o.occupation))}</b>${sp.length ? ` <span dir="auto">(${esc(sp.join(', '))})</span>` : ''}<br><span class="d-small" dir="auto">${esc(countryName(L, o.country))} · ${esc(how)}</span></li>`;
  }).join('');
  return `<div class="pd-occs"><h4>${esc(occT(L, 'cardOccs'))}</h4>${items ? `<ul>${items}</ul>` : `<p class="d-small">—</p>`}</div>`;
}
/** "Dietitian, Personal trainer" for titles; '' when the server sent no occupations. */
export const occTitles = (L, p) => (Array.isArray(shownOccs(p)) ? [...new Set(shownOccs(p).map(o => o.occupation))].map(c => occName(L, c)).join(', ') : '');
