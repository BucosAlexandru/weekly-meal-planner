// public/js/sync-ui.js — V3-D3: what the person sees of sync.
//   * the planner: a banner that offers to add this browser's data to the
//     account (Q1: "Importă / Nu acum"), and a short message after an import
//     or when the plan changed on another device;
//   * /cont/ (the dashboard): the "Sync" card (status, sync now, turn on,
//     undo import within 30 days).
// The HTML builders are pure (tested); every text is escaped.
import { syncT } from './sync-strings.js';

export const SYNC_CSS = '/css/sync.css';

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ESC[c]);

function fmtDate(ms, L, opts) {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  try { return new Intl.DateTimeFormat(L, opts).format(d); } catch (_) { return d.toISOString().slice(0, 10); }
}
export const fmtDay = (v, L) => fmtDate(typeof v === 'number' ? v : Date.parse(v), L, { day: 'numeric', month: 'long', year: 'numeric' });
export const fmtTime = (ms, L) => fmtDate(ms, L, { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' });

/** The line that says what an import added. */
export function importDoneText(L, counts) {
  const c = counts || {};
  const parts = [syncT(L, 'importDone', { items: c.items | 0, weeks: c.weeks | 0 })];
  if (c.plan) parts.push(syncT(L, 'importPlanAdded'));
  else if (c.versions) parts.push(syncT(L, 'importPlanKept'));
  return parts.join(' ');
}

/** The planner banner (only while this browser's data waits for a yes / no). */
export function bannerHtml(L, status, { busy = false, error = null } = {}) {
  if (!status || status.state !== 'needsImport') return '';
  return `<div class="sy-banner" role="region" aria-labelledby="sy-ask-t">`
    + `<p class="sy-t" id="sy-ask-t">${esc(syncT(L, 'askTitle'))}</p>`
    + `<p class="sy-p">${esc(syncT(L, 'askText'))}</p>`
    + (error ? `<p class="sy-err" role="alert">${esc(syncT(L, error === 'offline' ? 'failedOffline' : 'failed'))}</p>` : '')
    + `<div class="sy-acts"><button type="button" class="sy-btn p" data-sync-act="import"${busy ? ' disabled aria-busy="true"' : ''}>${esc(syncT(L, busy ? 'working' : 'askYes'))}</button>`
    + `<button type="button" class="sy-btn o" data-sync-act="later"${busy ? ' disabled' : ''}>${esc(syncT(L, 'askNo'))}</button></div></div>`;
}

/** The "Sync" card on /cont/. ui = { busy, error, msg, confirmUndo } */
export function cardHtml(L, status, ui = {}) {
  const st = status?.state || 'checking';
  if (st === 'off' || st === 'signedOut') return '';
  const lines = [];
  const acts = [];
  const btn = (act, label, cls = 'o', extra = '') => `<button type="button" class="d-btn ${cls}" data-sync-act="${act}"${ui.busy ? ' disabled' : ''}${extra}>${esc(label)}</button>`;
  if (st === 'needsImport') {
    lines.push(`<p class="sy-t">${esc(syncT(L, 'askTitle'))}</p><p class="d-muted">${esc(syncT(L, 'askText'))}</p>`);
    acts.push(btn('import', syncT(L, ui.busy ? 'working' : 'askYes'), 'p', ui.busy ? ' aria-busy="true"' : ''), btn('later', syncT(L, 'askNo')));
  } else {
    const key = { ok: 'stOk', readOnly: 'stReadOnly', declined: 'stDeclined', offline: 'stOffline', error: 'stError', checking: 'stChecking' }[st] || 'stChecking';
    lines.push(`<p class="sy-st sy-${esc(st)}">${esc(syncT(L, key))}</p>`);
    if (st === 'ok' && status.pending) lines.push(`<p class="d-muted">${esc(syncT(L, 'pending'))}</p>`);
    else if ((st === 'ok' || st === 'offline' || st === 'error') && status.lastOk) lines.push(`<p class="d-muted">${esc(syncT(L, 'lastOk', { time: fmtTime(status.lastOk, L) }))}</p>`);
    if (st === 'ok' || st === 'offline' || st === 'error') acts.push(btn('now', syncT(L, 'syncNow')));
    if (st === 'declined') acts.push(btn('enable', syncT(L, 'enable'), 'p'));
  }
  const imp = status?.import;
  if (imp && (st === 'ok' || st === 'readOnly' || st === 'offline' || st === 'error')) {
    lines.push(`<p class="d-muted sy-imp">${esc(syncT(L, 'importInfo', { date: fmtDay(imp.at, L), until: fmtDay(imp.until, L) }))}</p>`);
    if (ui.confirmUndo) {
      lines.push(`<div class="sy-confirm" role="group" aria-labelledby="sy-undo-q"><p id="sy-undo-q">${esc(syncT(L, 'undoAsk'))}</p>`
        + `<div class="sy-acts">${btn('undo-yes', syncT(L, 'undoYes'), 'p')}${btn('undo-no', syncT(L, 'undoNo'))}</div></div>`);
    } else {
      acts.push(btn('undo', syncT(L, 'undo')));
    }
  }
  const msg = ui.msg ? `<p class="sy-msg" role="status">${esc(ui.msg)}</p>` : '';
  const err = ui.error ? `<p class="sy-err" role="alert">${esc(syncT(L, ui.error === 'offline' ? 'failedOffline' : 'failed'))}</p>` : '';
  return `<section class="d-sec" id="dash-sync" aria-labelledby="d-sync"><div class="d-sh"><span class="ic" aria-hidden="true">🔄</span><h2 id="d-sync">${esc(syncT(L, 'title'))}</h2></div>`
    + `<div class="d-sb sy-card" aria-live="polite">${lines.join('')}${msg}${err}${acts.length ? `<div class="sy-acts">${acts.join('')}</div>` : ''}</div></section>`;
}

export function ensureCss(doc) {
  if (!doc || doc.querySelector(`link[href="${SYNC_CSS}"]`)) return;
  const l = doc.createElement('link');
  l.rel = 'stylesheet';
  l.href = SYNC_CSS;
  doc.head.appendChild(l);
}

// ── the planner (browser only) ──────────────────────────────────────────────
/**
 * Starts sync on a planner page and shows the banner / messages.
 * getLang() → the page's current language. Returns the controller.
 */
export async function mountPlannerSync({ win = window, doc = document, getLang, onChanged }) {
  const { startSync } = await import('./sync.js');
  const ctl = startSync({ win });
  let box = null;
  let note = null;
  let ui = { busy: false, error: null };
  let last = null;
  const L = () => (getLang ? getLang() : doc.documentElement.lang || 'en');

  function place() {
    if (box && box.isConnected) return box;
    const anchor = doc.getElementById('planner-heading')?.closest('section') || doc.querySelector('main');
    if (!anchor) return null;
    box = doc.createElement('div');
    box.className = 'sy-host';
    note = doc.createElement('p');
    note.className = 'sy-note';
    note.setAttribute('role', 'status');
    note.hidden = true;
    anchor.prepend(note);
    anchor.prepend(box);
    return box;
  }
  function draw() {
    const html = bannerHtml(L(), last, ui);
    if (!html && !box) return;
    if (html) ensureCss(doc);
    const b = place();
    if (!b) return;
    const focused = doc.activeElement && b.contains(doc.activeElement) ? doc.activeElement.getAttribute('data-sync-act') : null;
    b.innerHTML = html;
    if (focused) b.querySelector(`[data-sync-act="${focused}"]`)?.focus();
  }
  let noteTimer = null;
  function say(text) {
    ensureCss(doc);
    place();
    if (!note) return;
    note.textContent = text;
    note.hidden = false;
    if (noteTimer) win.clearTimeout(noteTimer);
    noteTimer = win.setTimeout(() => { note.hidden = true; }, 9000);
  }

  doc.addEventListener('click', async e => {
    const act = e.target.closest?.('.sy-banner [data-sync-act]')?.getAttribute('data-sync-act');
    if (!act) return;
    if (act === 'later') { ctl.decline(); return; }
    if (act === 'import') {
      ui = { busy: true, error: null }; draw();
      const r = await ctl.importNow();
      ui = { busy: false, error: r.ok ? null : (r.error === 'offline' ? 'offline' : 'failed') };
      draw();
      if (r.ok) say(importDoneText(L(), r.counts));
    }
  });

  // the page shows what changed; the person is told when the plan came from
  // another device, and when meals in it break a restriction chosen here
  function refresh(changed, remote) {
    return Promise.resolve(onChanged ? onChanged(new Set(changed)) : null).then(r => {
      const n = (r && r.breaking) | 0;
      if (remote || n) say([remote ? syncT(L(), 'remotePlan') : '', n ? syncT(L(), 'remoteConstraint', { n }) : ''].filter(Boolean).join(' '));
      return r;
    });
  }
  win.addEventListener('mp:sync', e => {
    const { status, changed, source } = e.detail || {};
    const prev = last;
    last = status;
    if (!prev || prev.state !== status.state || status.state === 'needsImport') draw();
    if (!(changed && changed.length)) return;
    // the plan changed because of another device (not an import from here):
    // fetched by this tab, or by another tab of this browser ('pulled');
    // 'tab' = the page of another tab saved it (shown, not announced)
    const remote = changed.includes('plan') && !ui.busy && (source === 'pulled' || (!source && prev && prev.state === 'ok' && status.state === 'ok'));
    refresh(changed, remote);
  });
  // the page found the stored plan changed while it was not looking (a tab
  // kept in the background or restored from the back/forward cache)
  ctl.refreshFromStorage = areas => refresh(areas, false);
  return ctl;
}
