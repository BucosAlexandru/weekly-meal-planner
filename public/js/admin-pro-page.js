// public/js/admin-pro-page.js — the owner's Pro verification panel
// (public/admin/pro/index.html; unlisted, noindex, not in the sitemap).
// Sign-in is the normal email + 6-digit code (same session as the site's
// account box). The server (api/admin-pro.js) decides who is the owner: for
// anyone else it answers 404 and this page shows "no access". Nothing here is
// trusted for authorisation.
import { ACCT_STRINGS, acctLang } from './account-strings.js';
import { ADMIN_STRINGS } from './admin-pro-strings.js';
import { ACCT_SESSION_KEY, VERIFY_ENDPOINT, esc } from './account.js';

export const ADMIN_ENDPOINT = '/api/admin-pro';
export const TABS = ['pending', 'verified', 'rejected', 'draft'];
const TAB_KEY = { pending: 'tabPending', verified: 'tabVerified', rejected: 'tabRejected', draft: 'tabDraft' };
const ACTION_KEY = { verify: 'aVerify', reject: 'aReject', revoke: 'aRevoke' };
const LANG_NAMES = { ro: 'Română', en: 'English', es: 'Español', fr: 'Français', de: 'Deutsch', pt: 'Português', ru: 'Русский', ar: 'العربية', zh: '中文', ja: '日本語', hi: 'हिन्दी', tr: 'Türkçe', it: 'Italiano', ko: '한국어' };

export function t(lang, key, vars = {}) {
  const L = acctLang(lang);
  const s = ADMIN_STRINGS[L]?.[key] ?? ACCT_STRINGS[L]?.[key] ?? ADMIN_STRINGS.en[key] ?? ACCT_STRINGS.en[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] === undefined ? m : String(vars[k])));
}
const fmt = (iso, L) => { if (!iso) return '—'; try { return new Date(iso).toLocaleDateString(acctLang(L), { day: 'numeric', month: 'short', year: 'numeric' }); } catch (_) { return String(iso).slice(0, 10); } };

/** One request card. Every value from the server is escaped. */
export function cardHtml(item, tab, L, ui = {}) {
  const row = (label, value) => (value ? `<div class="ap-row"><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>` : '');
  const id = esc(item.user_id);
  let actions = '';
  if (tab === 'pending') {
    actions = `<button type="button" class="btn btn-verify" data-ap-act="verify" data-id="${id}" data-name="${esc(item.full_name || item.email || '')}">${esc(t(L, 'verify'))}</button>`
      + reasonForm(id, 'reject', L, ui);
  } else if (tab === 'verified') {
    actions = reasonForm(id, 'revoke', L, ui);
  }
  const hist = (item.history || []).map(h => `<li>${esc(fmt(h.created_at, L))} · ${esc(t(L, ACTION_KEY[h.action] || h.action))} · ${esc(h.admin_email || '')}${h.reason ? ` · „${esc(h.reason)}”` : ''}</li>`).join('');
  return `<article class="ap-card" data-ap-card="${id}">`
    + `<h2>${esc(item.full_name || '—')} <span class="ap-prof">${esc(item.profession ? t(L, item.profession) : '—')}</span></h2>`
    + `<p class="ap-mail" dir="ltr">${esc(item.email || '')}</p><dl>`
    + row(t(L, 'fRegNo'), item.registration_no) + row(t(L, 'fOrg'), item.organization) + row(t(L, 'fCity'), item.city)
    + row(t(L, 'fPractice'), item.practice_name) + row(t(L, 'fLang'), item.practice_lang ? LANG_NAMES[item.practice_lang] || item.practice_lang : '')
    + row(t(L, 'fClients'), item.client_count) + `</dl>`
    + docsList(item.documents, L)
    + `<p class="pr-small">${esc(t(L, 'declared', { date: fmt(item.declaration_at, L) }))} · ${esc(t(L, 'submitted', { date: fmt(item.updated_at, L) }))}</p>`
    + (tab === 'verified' ? `<p class="pr-small">${esc(t(L, 'verifiedOn', { who: item.verified_by || '—', date: fmt(item.verified_at, L), until: fmt(item.reverify_by, L) }))}</p>` : '')
    + (tab === 'rejected' && item.rejection_reason ? `<p class="pr-small">${esc(t(L, 'reasonShown', { reason: item.rejection_reason }))}</p>` : '')
    + (hist ? `<details class="ap-hist"><summary>${esc(t(L, 'history'))}</summary><ul>${hist}</ul></details>` : '')
    + (actions ? `<div class="ap-actions">${actions}</div>` : '')
    + (ui.errorFor === item.user_id && ui.error ? `<p class="pr-msg pr-msg--err" role="alert">${esc(t(L, ui.error))}</p>` : '')
    + `</article>`;
}
// The professional's documents. A link is shown only for an http(s) URL from the
// server (a signed Storage URL valid 5 minutes); opened in a new tab without
// referrer or opener.
export function docsList(docs, L) {
  const list = Array.isArray(docs) ? docs : [];
  const kb = n => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round((n || 0) / 1024))} KB`);
  const safe = u => (typeof u === 'string' && /^https?:\/\//i.test(u) ? u : null);
  const items = list.map(d => {
    const url = safe(d.url);
    return `<li><span dir="auto">${esc(d.name || '—')}</span> <span class="pr-small">${esc(kb(d.size))}</span>`
      + (url ? ` <a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(t(L, 'aOpen'))}</a>` : '') + `</li>`;
  }).join('');
  return `<div class="ap-docs"><h3>${esc(t(L, 'aDocs'))}</h3>`
    + (items ? `<ul>${items}</ul><p class="pr-small">${esc(t(L, 'aLinkNote'))}</p>` : `<p class="pr-small">${esc(t(L, 'aNoDocs'))}</p>`) + `</div>`;
}

function reasonForm(id, action, L, ui) {
  return `<form class="ap-reason" data-ap-form="${action}" data-id="${id}" novalidate>`
    + `<label for="ap-r-${action}-${id}">${esc(t(L, 'reasonLabel'))}</label>`
    + `<input id="ap-r-${action}-${id}" name="reason" class="access-input" maxlength="500" value="${esc(ui.drafts?.[`${action}:${id}`] || '')}">`
    + `<button type="submit" class="btn btn-ap-${action}">${esc(t(L, action))}</button></form>`;
}

export function pageHtml(state, L) {
  const head = `<header class="ap-head"><h1>${esc(t(L, 'title'))}</h1>`
    + `<label class="pr-sr" for="ap-lang">Language</label><select id="ap-lang" data-ap-lang>${Object.entries(LANG_NAMES).map(([c, n]) => `<option value="${c}"${c === L ? ' selected' : ''}>${n}</option>`).join('')}</select></header>`;
  const msg = state.msg ? `<p class="pr-msg pr-msg--${state.msg.kind === 'ok' ? 'ok' : 'err'}" role="status">${esc(t(L, state.msg.key, state.msg.vars || {}))}</p>` : '';
  if (state.view === 'email' || state.view === 'code') {
    const form = state.view === 'email'
      ? `<form data-ap-form="email" novalidate><label for="ap-email">${esc(t(L, 'emailLabel'))}</label><input id="ap-email" name="email" type="email" autocomplete="email" dir="ltr" class="access-input" value="${esc(state.email || '')}"><button class="btn btn-verify" type="submit"${state.busy ? ' disabled' : ''}>${esc(t(L, 'send'))}</button></form>`
      : `<p>${esc(t(L, 'sent', { email: state.email }))}</p><form data-ap-form="code" novalidate><label for="ap-code">${esc(t(L, 'codeLabel'))}</label><input id="ap-code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" dir="ltr" class="access-input pr-otp"><button class="btn btn-verify" type="submit"${state.busy ? ' disabled' : ''}>${esc(t(L, 'confirm'))}</button></form>`;
    return head + `<main class="ap-main">${msg}${form}</main>`;
  }
  if (state.view === 'denied') return head + `<main class="ap-main"><p>${esc(t(L, 'noAccess'))}</p><button type="button" class="pr-link" data-ap-act="signout">${esc(t(L, 'signOut'))}</button></main>`;
  const tabs = `<nav class="ap-tabs" role="tablist">${TABS.map(k => `<button type="button" role="tab" aria-selected="${k === state.tab}" data-ap-tab="${k}">${esc(t(L, TAB_KEY[k]))}</button>`).join('')}</nav>`;
  const list = state.loading ? `<p aria-busy="true">${esc(t(L, 'checking'))}</p>`
    : (state.items.length ? state.items.map(it => cardHtml(it, state.tab, L, state)).join('') : `<p class="ap-empty">${esc(t(L, 'empty'))}</p>`);
  return head + `<main class="ap-main"><p class="acct-lead">${esc(t(L, 'lead'))}</p>${tabs}${msg}`
    + `<div class="ap-bar"><button type="button" class="pr-link" data-ap-act="reload">${esc(t(L, 'reload'))}</button><button type="button" class="pr-link" data-ap-act="signout">${esc(t(L, 'signOut'))}</button></div>`
    + `<section class="ap-list" aria-live="polite">${list}</section></main>`;
}

// ── controller ──────────────────────────────────────────────────────────────
export function createPanel({ lang = 'ro', fetch: fetchFn, storage, confirm: confirmFn = () => true, render = () => {} } = {}) {
  let L = acctLang(lang);
  const state = { view: 'email', email: '', busy: false, msg: null, tab: 'pending', items: [], loading: false, error: null, errorFor: null, drafts: {} };
  const draw = () => render(state, L);
  const readSession = () => { try { const s = JSON.parse(storage?.getItem(ACCT_SESSION_KEY) || 'null'); return s?.access_token ? s : null; } catch (_) { return null; } };
  const writeSession = s => { try { if (s) storage.setItem(ACCT_SESSION_KEY, JSON.stringify({ access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at ?? null })); else storage.removeItem(ACCT_SESSION_KEY); } catch (_) {} };
  async function call(url, { method = 'GET', body, token } = {}) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;
    try { const r = await fetchFn(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }); let b = {}; try { b = await r.json(); } catch (_) {} return { status: r.status, body: b || {} }; } catch (_) { return { status: 0, body: {} }; }
  }
  async function refresh() {
    const s = readSession(); if (!s?.refresh_token) return false;
    const r = await call(VERIFY_ENDPOINT, { method: 'POST', body: { step: 'refresh', refresh_token: s.refresh_token } });
    if (r.status === 200 && r.body.session) { writeSession(r.body.session); return true; }
    return false;
  }
  async function admin(url, opts = {}, retried = false) {
    const s = readSession(); if (!s) return { status: 401, body: {} };
    const r = await call(url, { ...opts, token: s.access_token });
    if (r.status === 404 && !retried && await refresh()) return admin(url, opts, true); // expired token looks like "no access"
    return r;
  }
  const fail = r => (r.status === 0 ? { key: 'offline' } : r.status === 429 ? { key: 'rate', vars: { min: Math.max(1, Math.ceil((r.body.retryAfterSec || 60) / 60)) } } : r.status === 503 ? { key: 'unavailable' } : { key: 'generic' });

  async function load() {
    state.view = 'list'; state.loading = true; draw();
    const r = await admin(`${ADMIN_ENDPOINT}?status=${state.tab}`);
    state.loading = false;
    if (r.status === 200) { state.items = Array.isArray(r.body.items) ? r.body.items : []; draw(); return; }
    if (r.status === 404 || r.status === 401) { state.view = 'denied'; state.items = []; draw(); return; }
    state.msg = fail(r); draw();
  }

  return {
    state,
    setLang(next) { L = acctLang(next); draw(); },
    async init() { if (readSession()) await load(); else draw(); },
    async request(email) {
      state.email = String(email || '').trim().toLowerCase(); state.msg = null;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(state.email)) { state.msg = { key: 'badEmail' }; draw(); return; }
      state.busy = true; draw();
      const r = await call(VERIFY_ENDPOINT, { method: 'POST', body: { step: 'request', email: state.email, purpose: 'account', lang: L } });
      state.busy = false;
      if (r.status === 200) { state.view = 'code'; draw(); return; }
      state.msg = fail(r); draw();
    },
    async confirm(code) {
      const c = String(code || '').replace(/\D/g, '');
      if (c.length !== 6) { state.msg = { key: 'badCode' }; draw(); return; }
      state.busy = true; state.msg = null; draw();
      const r = await call(VERIFY_ENDPOINT, { method: 'POST', body: { step: 'confirm', email: state.email, code: c } });
      state.busy = false;
      if (r.status === 200 && r.body.session) { writeSession(r.body.session); await load(); return; }
      state.msg = r.status === 400 ? { key: 'badCode' } : fail(r); draw();
    },
    async tab(k) { if (!TABS.includes(k)) return; state.tab = k; state.msg = null; state.error = null; await load(); },
    reload: () => load(),
    async decide(action, id, reason = '', name = '') {
      state.error = null; state.errorFor = null; state.msg = null;
      if (action !== 'verify') {
        state.drafts[`${action}:${id}`] = reason;
        if (String(reason).trim().length < 3) { state.error = 'reasonShort'; state.errorFor = id; draw(); return; }
      } else if (!confirmFn(t(L, 'confirmVerify', { name }))) return;
      const r = await admin(ADMIN_ENDPOINT, { method: 'POST', body: { action, user_id: id, ...(action === 'verify' ? {} : { reason: String(reason).trim() }) } });
      if (r.status === 200) { delete state.drafts[`${action}:${id}`]; await load(); state.msg = { key: 'done', kind: 'ok' }; draw(); return; }
      if (r.status === 409) { await load(); state.msg = { key: 'changed' }; draw(); return; }
      if (r.status === 400) { state.error = r.body.error === 'reason_required' ? 'reasonShort' : 'generic'; state.errorFor = id; draw(); return; }
      if (r.status === 404) { state.view = 'denied'; draw(); return; }
      state.msg = fail(r); draw();
    },
    signOut() { writeSession(null); Object.assign(state, { view: 'email', email: '', items: [], msg: null }); draw(); },
  };
}

// ── page wiring ─────────────────────────────────────────────────────────────
export function mountPanel(doc = document, win = window) {
  const root = doc.getElementById('ap-root');
  if (!root) return null;
  let storage = null; try { storage = win.localStorage; } catch (_) {}
  const pick = () => { const q = new URLSearchParams(win.location.search).get('lang'); if (q) return q; try { return win.localStorage.getItem('mp:adminLang') || (win.navigator.language || 'ro').slice(0, 2); } catch (_) { return 'ro'; } };
  const panel = createPanel({
    lang: pick(), fetch: (u, o) => win.fetch(u, o), storage, confirm: m => win.confirm(m),
    render: (state, L) => {
      doc.documentElement.lang = L; doc.documentElement.dir = L === 'ar' ? 'rtl' : 'ltr';
      doc.title = t(L, 'title');
      root.innerHTML = pageHtml(state, L);
    },
  });
  root.addEventListener('submit', e => {
    const f = e.target.closest('form'); if (!f) return; e.preventDefault();
    const k = f.getAttribute('data-ap-form');
    if (k === 'email') return panel.request(f.elements.email.value);
    if (k === 'code') return panel.confirm(f.elements.code.value);
    if (k === 'reject' || k === 'revoke') return panel.decide(k, f.getAttribute('data-id'), f.elements.reason.value);
  });
  root.addEventListener('click', e => {
    const b = e.target.closest('[data-ap-act],[data-ap-tab]'); if (!b) return;
    if (b.hasAttribute('data-ap-tab')) return panel.tab(b.getAttribute('data-ap-tab'));
    const a = b.getAttribute('data-ap-act');
    if (a === 'verify') return panel.decide('verify', b.getAttribute('data-id'), '', b.getAttribute('data-name'));
    if (a === 'reload') return panel.reload();
    if (a === 'signout') return panel.signOut();
  });
  root.addEventListener('change', e => {
    if (e.target.matches('[data-ap-lang]')) { try { win.localStorage.setItem('mp:adminLang', e.target.value); } catch (_) {} panel.setLang(e.target.value); }
  });
  panel.init();
  return panel;
}

if (typeof document !== 'undefined' && document.getElementById('ap-root')) mountPanel();
