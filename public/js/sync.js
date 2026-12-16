// public/js/sync.js — V3-D3: keeps this browser's planner data in step with
// the account (plan package D3; spec V3 §2.3). The rules are in
// sync-core.js (pure, tested) and in the database; this file only talks to
// /api/sync, reads and writes localStorage, and tells the page what changed.
//
// Runs only for a signed-in account on a deployment with the `sync` switch
// on: /api/sync answers 404 otherwise and this stops for the page's lifetime.
// Free use without an account never loads it.
//
// The page learns about it through a window event 'mp:sync' with
// detail = { status, changed: [areas], source } (areas: 'plan', 'history',
// 'favs', 'taste', 'pantry'; source: undefined = this tab's own sync,
// 'pulled' = another tab of this browser brought it from the account,
// 'tab' = another tab's page saved it); status = { state, premium, lastOk, import, pending,
// imported } where state is one of
//   signedOut · off · checking · needsImport · declined · ok · readOnly ·
//   offline · error
import { ACCT_SESSION_KEY, VERIFY_ENDPOINT } from './account.js';
import {
  SYNC_KEY, SNAPSHOT_KEY, SYNCED_KEYS, readLocal, isEmptyLocal, emptyBase, parseState, serializeState,
  diffLocal, importBatch, importedBase, coveredBy, afterPush, keptPlan, applyPull, writesFor, makeSnapshot, parseSnapshot,
  importSummary,
} from './sync-core.js';

export const SYNC_ENDPOINT = '/api/sync';
export const TICK_MS = 3000;          // how often local changes are looked for
export const PULL_MS = 30000;         // how often the account is asked "anything new?"
const ALL_AREAS = ['plan', 'history', 'favs', 'taste', 'pantry'];
// SYNCED_KEYS and ALL_AREAS name the same five things, in the same order
const AREA_OF_KEY = new Map(SYNCED_KEYS.map((k, i) => [k, ALL_AREAS[i]]));
// writes of other tabs that arrive together are told to the page once
const TAB_BATCH_MS = 40;

export function startSync({ win = window, storage = null, now = () => Date.now(), tickMs = TICK_MS, pullMs = PULL_MS, fetchFn = null } = {}) {
  const store = storage || (() => { try { return win.localStorage; } catch (_) { return null; } })();
  const get = k => { try { return store ? store.getItem(k) : null; } catch (_) { return null; } };
  const set = (k, v) => { if (!store) return false; try { if (v === null) store.removeItem(k); else store.setItem(k, v); return true; } catch (_) { return false; } };
  const doFetch = fetchFn || ((...a) => win.fetch(...a));

  let status = { state: 'checking', premium: false, lastOk: null, import: null, pending: false, imported: null };
  let stopped = false;
  let busy = false;
  let lastPull = 0;
  let lastDiffKey = null;
  let backoffUntil = 0;
  let timer = null;
  let lastPullBody = null;

  const emit = (changed = [], source) => {
    try { win.dispatchEvent(new win.CustomEvent('mp:sync', { detail: { status: { ...status }, changed, ...(source ? { source } : {}) } })); } catch (_) { /* old browser */ }
  };
  const setStatus = (patch, changed = []) => { status = { ...status, ...patch }; emit(changed); };
  const readState = () => parseState(get(SYNC_KEY)) || { v: 1 };
  const writeState = st => set(SYNC_KEY, serializeState(st));

  // ── network ───────────────────────────────────────────────────────────────
  const readSession = () => { try { const s = JSON.parse(get(ACCT_SESSION_KEY) || 'null'); return s && s.access_token && s.refresh_token ? s : null; } catch (_) { return null; } };
  const writeSession = s => set(ACCT_SESSION_KEY, s ? JSON.stringify({ access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at ?? null }) : null);
  async function raw(url, { method = 'GET', body, token } = {}) {
    const h = {};
    if (body !== undefined) h['Content-Type'] = 'application/json';
    if (token) h.Authorization = `Bearer ${token}`;
    try {
      const r = await doFetch(url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), credentials: 'same-origin', cache: 'no-store' });
      let data = null; try { data = await r.json(); } catch (_) { data = null; }
      const retry = Number(r.headers?.get?.('Retry-After')) || 0;
      return { status: r.status, body: data || {}, retry };
    } catch (_) { return { status: 0, body: {}, retry: 0 }; }
  }
  async function api(method, query, body, retried = false) {
    const s = readSession();
    if (!s) return { status: 401, body: {} };
    const r = await raw(SYNC_ENDPOINT + (query || ''), { method, body, token: s.access_token });
    if (r.status === 401 && !retried) {
      const f = await raw(VERIFY_ENDPOINT, { method: 'POST', body: { step: 'refresh', refresh_token: s.refresh_token } });
      if (f.status === 200 && f.body.session) { writeSession(f.body.session); return api(method, query, body, true); }
      if (f.status === 400 || f.status === 401) writeSession(null);
    }
    return r;
  }
  // a non-success answer → the state to show (null: handled by the caller)
  function trouble(r) {
    if (r.status === 404 && r.body.error === 'not_enabled') { stopped = true; return 'off'; }
    if (r.status === 401) return 'signedOut';
    if (r.status === 0) return 'offline';
    if (r.status === 429) { backoffUntil = now() + Math.max(30, r.retry || 60) * 1000; return null; }
    backoffUntil = now() + 60000;
    return 'error';
  }

  // ── applying the account's data here ──────────────────────────────────────
  function writeModel(model, areas) {
    const writes = writesFor(model, areas);
    for (const [k, v] of Object.entries(writes)) set(k, v);
  }

  async function pull() {
    const st = readState();
    const linked = st.linked && st.user;
    const r = await api('GET', `?since=${linked ? st.rev : 0}`);
    lastPull = now();
    if (r.status !== 200) { const s = trouble(r); if (s) setStatus({ state: s }); return false; }
    const p = r.body;
    lastPullBody = p;
    const premium = p.premium === true;
    const imp = p.import && typeof p.import.id === 'string' ? p.import : null;
    const snap = parseSnapshot(get(SNAPSHOT_KEY));
    const importInfo = imp ? { ...imp, counts: importSummary(imp.counts), canRestore: !!(snap && snap.importId === imp.id && snap.user === p.user) } : null;

    if (linked && st.user === p.user) {
      // read fresh: the page may have changed something while we waited
      const local = readLocal(get);
      const res = applyPull({ ...emptyBase(st.user), ...st }, local, p);
      if (res.changed.size) writeModel(res.local, res.changed);
      writeState({ ...st, ...res.base, v: 1, linked: true, user: p.user, lastOk: now() });
      setStatus({ state: premium ? 'ok' : 'readOnly', premium, lastOk: now(), import: importInfo }, [...res.changed]);
      return true;
    }

    // first time for this account in this browser
    const local = readLocal(get);
    if (premium && (isEmptyLocal(local) || coveredBy(local, p))) {
      linkWith(p);
      setStatus({ state: 'ok', premium, lastOk: now(), import: importInfo }, ALL_AREAS);
      return true;
    }
    if (!premium) { setStatus({ state: 'readOnly', premium, import: importInfo }); return true; }
    const declined = st.user === p.user && Number.isSafeInteger(st.declinedAt);
    setStatus({ state: declined ? 'declined' : 'needsImport', premium, import: importInfo });
    return true;
  }

  // the browser takes the account's data as it is (nothing of its own is lost:
  // it was either covered, or imported just before)
  function linkWith(p) {
    const empty = { ...emptyBase(p.user) };
    const fresh = applyPull(empty, readLocal(() => null), { ...p, full: true });
    writeModel(fresh.local, new Set(ALL_AREAS));
    writeState({ ...fresh.base, v: 1, linked: true, user: p.user, lastOk: now() });
  }

  async function push(immediate = false) {
    const st = readState();
    if (!(st.linked && st.user) || !status.premium) return false;
    const base = { ...emptyBase(st.user), ...st };
    const local = readLocal(get);
    const batch = diffLocal(base, local, now());
    if (!batch) { lastDiffKey = null; if (status.pending) setStatus({ pending: false }); return false; }
    // wait until the change has settled (typing, several clicks) before sending
    const key = JSON.stringify({ ...batch, plan: batch.plan && { ...batch.plan, s: 0 } });
    if (!immediate && key !== lastDiffKey) { lastDiffKey = key; if (!status.pending) setStatus({ pending: true }); return false; }
    const r = await api('POST', '', { action: 'push', ...batch });
    if (r.status !== 200) {
      if (r.status === 403 && r.body.error === 'premium_needed') { setStatus({ state: 'readOnly', premium: false }); return false; }
      const s = trouble(r);
      if (s) setStatus({ state: s, pending: true });
      return false;
    }
    lastDiffKey = null;
    let next = afterPush(base, batch, r.body);
    const changed = [];
    const kept = keptPlan(next, readLocal(get), r.body, batch.plan ? batch.plan.slots : undefined);
    if (kept) {
      next = kept.base;
      if (kept.changed.size) { writeModel(kept.local, kept.changed); changed.push(...kept.changed); }
    }
    writeState({ ...st, ...next, v: 1, linked: true, user: st.user, lastOk: now() });
    setStatus({ state: 'ok', pending: false, lastOk: now() }, changed);
    await pull();   // others' changes, and the revision cursor
    return true;
  }

  // offline or failing: still say whether changes are waiting to be sent
  function notePending() {
    const st = readState();
    if (!(st.linked && st.user)) return;
    const waiting = !!diffLocal({ ...emptyBase(st.user), ...st }, readLocal(get), now());
    if (waiting !== status.pending) setStatus({ pending: waiting });
  }

  // every network action of this browser runs alone: one at a time in this
  // tab (busy) and across tabs (Web Locks, where available)
  async function exclusive(fn) {
    if (busy) return { ok: false, error: 'busy' };
    busy = true;
    try {
      return win.navigator?.locks?.request ? await win.navigator.locks.request('mp-sync', fn) : await fn();
    } finally { busy = false; }
  }

  async function tick(force = false, immediate = false) {
    if (stopped || busy) return;
    if (!readSession()) { if (status.state !== 'signedOut') setStatus({ state: 'signedOut' }); return; }
    if (now() < backoffUntil && !force) return;
    await exclusive(async () => {
      if (status.state === 'signedOut' || status.state === 'checking' || force || now() - lastPull >= pullMs) {
        if (!(await pull())) { notePending(); return; }
      }
      if (status.state === 'ok' || status.state === 'offline' || status.state === 'error') await push(immediate);
    });
  }

  // ── what the person can do ────────────────────────────────────────────────
  async function importNow() {
    return exclusive(async () => {
      const p = lastPullBody;
      if (!p || !p.user || !status.premium) return { ok: false, error: 'not_ready' };
      // Q1 step 1: a full copy of this browser's data, before anything is sent
      if (!set(SNAPSHOT_KEY, makeSnapshot(get, p.user, now()))) return { ok: false, error: 'storage' };
      const sent = readLocal(get);
      const batch = importBatch(sent);
      const r = await api('POST', '', { action: 'push', import: true, ...batch });
      if (r.status !== 200) {
        const s = r.status === 403 ? 'readOnly' : trouble(r);
        if (s) setStatus({ state: s });
        return { ok: false, error: r.body.error || (r.status === 0 ? 'offline' : 'server') };
      }
      const snap = JSON.parse(get(SNAPSHOT_KEY));
      snap.importId = r.body.import?.id || null;
      set(SNAPSHOT_KEY, JSON.stringify(snap));
      const g = await api('GET', '?since=0');
      if (g.status !== 200) { setStatus({ state: 'error' }); return { ok: false, error: 'server' }; }
      lastPullBody = g.body;
      // merged with what is here NOW: a change made while the import was on
      // its way stays, and is sent like any other change
      const st0 = readState();
      const res = applyPull(importedBase(g.body.user, sent), readLocal(get), { ...g.body, full: true });
      writeModel(res.local, new Set(ALL_AREAS));
      writeState({ ...st0, ...res.base, v: 1, linked: true, user: g.body.user, lastOk: now(), declinedAt: undefined });
      const counts = importSummary(r.body.import?.counts);
      const imp = g.body.import ? { ...g.body.import, counts: importSummary(g.body.import.counts), canRestore: true } : null;
      setStatus({ state: 'ok', lastOk: now(), import: imp, imported: counts }, ALL_AREAS);
      return { ok: true, counts };
    });
  }

  function decline() {
    const user = lastPullBody?.user;
    if (!user) return;
    writeState({ v: 1, user, declinedAt: now() });
    setStatus({ state: 'declined' });
  }

  async function enable() {
    const st = readState();
    if (st.user && !st.linked) writeState({ v: 1, user: st.user });
    await tick(true);
  }

  async function undoImport() {
    const imp = status.import;
    if (!imp) return { ok: false, error: 'not_found' };
    let again = false;
    const r0 = await exclusive(async () => {
      const r = await api('POST', '', { action: 'undo_import', id: imp.id });
      if (r.status !== 200 && r.status !== 409) return { ok: false, error: r.body.error || (r.status === 0 ? 'offline' : 'server') };
      const snap = parseSnapshot(get(SNAPSHOT_KEY));
      if (snap && snap.importId === imp.id) {
        // this browser goes back exactly to how it was before the import, and stops syncing
        for (const k of SYNCED_KEYS) set(k, snap.keys[k]);
        set(SNAPSHOT_KEY, null);
        writeState({ v: 1, user: snap.user, declinedAt: now() });
        setStatus({ state: 'declined', import: null, imported: null }, ALL_AREAS);
        return { ok: true, restored: true };
      }
      setStatus({ import: null, imported: null });
      again = true;
      return { ok: true, restored: false };
    });
    if (again) await tick(true);   // the removals reach this browser like any change
    return r0;
  }

  // ── wiring ────────────────────────────────────────────────────────────────
  const onOnline = () => { backoffUntil = 0; tick(true); };
  const onVisible = () => { if (win.document?.visibilityState === 'visible') tick(true); };
  // Another tab wrote. Every pull rewrites mp:sync (rev, lastOk), so reacting
  // to each write would make two open tabs pull each other in a loop: only a
  // change of account, of linking or of the "not now" choice counts.
  const who = v => { try { const x = JSON.parse(v || 'null'); return x ? [x.user || '', x.linked === true, x.declinedAt || 0].join('|') : ''; } catch (_) { return ''; } };
  // Another tab wrote planner data (found on Preview, Etapa 2 test 3b): this
  // page must show it, or its next save would put the old plan back over
  // it unseen. Only told to the page, never sent and never fetched (the
  // writing tab does that), so two tabs cannot set each other off. A pull
  // writes the data and then advances the revision in the same moment; a
  // page's own edit does not move the revision: that tells "another device"
  // from "another tab".
  const revOf = v => { try { return Number(JSON.parse(v || 'null')?.rev) || 0; } catch (_) { return 0; } };
  let tabBatch = null;
  const flushTabBatch = () => {
    const b = tabBatch;
    tabBatch = null;
    if (stopped || !b || !b.areas.size) return;
    emit(ALL_AREAS.filter(a => b.areas.has(a)), b.pulled ? 'pulled' : 'tab');
  };
  const onStorage = e => {
    if (e.key === ACCT_SESSION_KEY || (e.key === SYNC_KEY && who(e.oldValue) !== who(e.newValue))) { lastPull = 0; tick(true); }
    const area = AREA_OF_KEY.get(e.key);
    const pulled = e.key === SYNC_KEY && revOf(e.newValue) > revOf(e.oldValue);
    if (stopped || (!area && !pulled)) return;
    if (!tabBatch) {
      tabBatch = { areas: new Set(), pulled: false };
      (win.setTimeout ? win.setTimeout.bind(win) : setTimeout)(flushTabBatch, TAB_BATCH_MS);
    }
    if (area) tabBatch.areas.add(area);
    if (pulled) tabBatch.pulled = true;
  };
  win.addEventListener?.('online', onOnline);
  win.addEventListener?.('offline', () => setStatus({ state: 'offline' }));
  win.document?.addEventListener?.('visibilitychange', onVisible);
  win.addEventListener?.('storage', onStorage);
  timer = win.setInterval ? win.setInterval(() => tick(false), tickMs) : null;
  tick(true);

  return {
    get status() { return { ...status }; },
    importNow, decline, enable, undoImport,
    syncNow: () => { lastDiffKey = null; backoffUntil = 0; return tick(true, true); },
    stop() {
      stopped = true;
      if (timer && win.clearInterval) win.clearInterval(timer);
      win.removeEventListener?.('online', onOnline);
      win.document?.removeEventListener?.('visibilitychange', onVisible);
      win.removeEventListener?.('storage', onStorage);
    },
    _tick: tick, _push: push, _pull: pull,
  };
}
