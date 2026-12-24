// Offline test backends for api/stripe-webhook.js (SEC-002). Not a test file.
//
//  - fakeTokens: an in-memory `tokens` table behind globalThis.fetch that speaks
//    the PostgREST subset the webhook uses (select / update / insert / upsert,
//    filters eq, neq, is, in, or(...)). Any non-local URL is refused.
//  - fakeStripe: replaces node:https.request so stripe-node never leaves the
//    machine; serves GET /v1/subscriptions/:id and /v1/customers/:id from maps,
//    and can be told to fail.
// Must be imported BEFORE the webhook module (it builds its clients at import).
import https from 'node:https';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';

export const LOCAL_SUPABASE = 'http://127.0.0.1:9';

// ── PostgREST subset ────────────────────────────────────────────────────────
const splitTop = s => { const out = []; let depth = 0, cur = '';
  for (const ch of s) { if (ch === '(') depth++; if (ch === ')') depth--; if (ch === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += ch; }
  if (cur) out.push(cur); return out; };
const val = v => (v === 'null' ? null : v);
function cond(row, col, op, arg) {
  // SQL: NULL NOT IN (...) / NULL <> x are not true
  if (op === 'not') { if (row[col] == null) return false; const i = arg.indexOf('.'); return !cond(row, col, arg.slice(0, i), arg.slice(i + 1)); }
  const x = row[col] == null ? null : String(row[col]);
  switch (op) {
    case 'eq': return x !== null && x === arg;
    case 'neq': return x !== null && x !== arg; // SQL: NULL <> 'a' is not true
    case 'is': return arg === 'null' ? x === null : String(x) === arg;
    case 'in': return x !== null && arg.replace(/^\(|\)$/g, '').split(',').includes(x);
    case 'lt': return x !== null && Number(x) < Number(arg);
    case 'lte': return x !== null && Number(x) <= Number(arg);
    case 'gt': return x !== null && Number(x) > Number(arg);
    case 'gte': return x !== null && Number(x) >= Number(arg);
    default: throw new Error('fake PostgREST: unsupported op ' + op);
  }
}
// One logic-tree term: and(...), or(...), col.op.value, col.not.op.value
function term(row, t) {
  const m = /^(and|or)\((.*)\)$/.exec(t);
  if (m) { const parts = splitTop(m[2]); return m[1] === 'and' ? parts.every(p => term(row, p)) : parts.some(p => term(row, p)); }
  const [col, op, ...rest] = t.split('.');
  return cond(row, col, op, rest.join('.'));
}
function matches(row, params) {
  for (const [k, v] of params) {
    if (['select', 'on_conflict', 'order', 'limit', 'columns'].includes(k)) continue;
    if (k === 'or' || k === 'and') { if (!term(row, `${k}${v}`)) return false; continue; }
    const i = v.indexOf('.');
    if (!cond(row, k, v.slice(0, i), v.slice(i + 1))) return false;
  }
  return true;
}
const header = (h, name) => (h instanceof Headers ? h.get(name) : (h?.[name] ?? h?.[name.toLowerCase()])) || '';

// SEC-005: `tokens.stripe_synced_at` exists only after the owner's migration.
// By default the fake models production TODAY (no such column): PostgREST
// answers PGRST204 for it in a payload and 42703 for it in a filter, exactly
// as the real API does. Tests of the read-time guard turn it on with
// setSyncedColumn(true).
const PENDING_COLUMN = 'stripe_synced_at';

// SEC-006: the ordering ticket (rpc stripe_sync_ticket + tokens.stripe_sync_seq)
// and the event ledger (rpc stripe_event_claim / _finish / _release) exist only
// after the SEC-006 migration. Off by default (= a project without it):
// PostgREST answers PGRST202 for an unknown function, PGRST204 / 42703 for the
// column. setSeq(true) / setLedger(true) model the migrated project, with the
// same semantics as the SQL (see docs/autonomous/reports/staged/SEC-006).
const SEQ_COLUMN = 'stripe_sync_seq';
const LEASE_MS = 120000;

export function fakeTokens() {
  const tables = { tokens: [], events: [] };
  let nextId = 1;
  const log = [];
  let syncedColumn = false;
  let seq = false, ticket = 0, ticketDown = false, beforeInsert = null, beforeTakeover = null;
  let ledger = false; const ledgerRows = new Map();
  const rpcs = {
    stripe_sync_ticket: () => (seq ? ++ticket : undefined),
    stripe_event_claim: ({ p_id, p_type }) => {
      if (!ledger) return undefined;
      const r = ledgerRows.get(p_id);
      if (!r) { ledgerRows.set(p_id, { type: p_type, attempts: 1, lease: Date.now() + LEASE_MS, processed: null }); return 'new'; }
      if (r.processed) return 'done';
      if (r.lease && r.lease > Date.now()) return 'busy';
      r.attempts++; r.lease = Date.now() + LEASE_MS; return 'new';
    },
    stripe_event_finish: ({ p_id, p_outcome }) => {
      if (!ledger) return undefined;
      const r = ledgerRows.get(p_id); if (r) { r.processed = Date.now(); r.lease = null; r.outcome = p_outcome; } return null;
    },
    stripe_event_release: ({ p_id }) => {
      if (!ledger) return undefined;
      const r = ledgerRows.get(p_id); if (r && !r.processed) r.lease = null; return null;
    },
  };
  let absent = new Set();   // other columns a project may not have yet (V3-P3C: paid_until)
  const pgError = (code, message) => new Response(JSON.stringify({ code, message, details: null, hint: null }), { status: 400, headers: { 'content-type': 'application/json' } });
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    if (u.origin !== LOCAL_SUPABASE) throw new Error('blocked non-local fetch: ' + u.origin);
    const table = u.pathname.split('/').pop();
    if (u.pathname.includes('/rpc/')) {
      const args = init.body ? JSON.parse(init.body) : {};
      log.push({ method: 'RPC', table, query: '', body: args });
      const out = rpcs[table] ? rpcs[table](args) : undefined;
      if (table === 'stripe_sync_ticket' && ticketDown) return pgError('57P01', 'offline fake: database restarting');
      if (out === undefined) return new Response(JSON.stringify({ code: 'PGRST202', message: `Could not find the function public.${table} in the schema cache`, details: null, hint: null }), { status: 404, headers: { 'content-type': 'application/json' } });
      return new Response(JSON.stringify(out), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    const rows = tables[table] || (tables[table] = []);
    const method = (init.method || 'GET').toUpperCase();
    const params = [...u.searchParams.entries()];
    const body = init.body ? JSON.parse(init.body) : null;
    const prefer = header(init.headers, 'Prefer');
    log.push({ method, table, query: decodeURIComponent(u.search), body });
    if (table === 'tokens' && !syncedColumn) {
      if ([].concat(body || []).some(b => b && Object.prototype.hasOwnProperty.call(b, PENDING_COLUMN))) {
        return pgError('PGRST204', `Could not find the '${PENDING_COLUMN}' column of 'tokens' in the schema cache`);
      }
      if (params.some(([k, v]) => k === PENDING_COLUMN || v.includes(PENDING_COLUMN))) {
        return pgError('42703', `column tokens.${PENDING_COLUMN} does not exist`);
      }
    }
    if (table === 'tokens' && !seq) {
      if ([].concat(body || []).some(b => b && Object.prototype.hasOwnProperty.call(b, SEQ_COLUMN))) {
        return pgError('PGRST204', `Could not find the '${SEQ_COLUMN}' column of 'tokens' in the schema cache`);
      }
      if (params.some(([k, v]) => k === SEQ_COLUMN || v.includes(SEQ_COLUMN))) {
        return pgError('42703', `column tokens.${SEQ_COLUMN} does not exist`);
      }
    }
    if (table === 'tokens') {
      const miss = [...absent].find(c => [].concat(body || []).some(b => b && Object.prototype.hasOwnProperty.call(b, c)));
      if (miss) return pgError('PGRST204', `Could not find the '${miss}' column of 'tokens' in the schema cache`);
    }
    let out = [];
    if (method === 'GET') {
      out = rows.filter(r => matches(r, params));
      const ord = params.find(([k]) => k === 'order')?.[1];
      if (ord) { const [col, dir] = ord.split('.'); out.sort((a, b) => (a[col] > b[col] ? 1 : a[col] < b[col] ? -1 : 0) * (dir === 'desc' ? -1 : 1)); }
      const lim = params.find(([k]) => k === 'limit')?.[1];
      if (lim) out = out.slice(0, Number(lim));
    } else if (method === 'PATCH') {
      if (table === 'tokens' && beforeTakeover && params.some(([k, v]) => k === 'id' && v.startsWith('eq.'))) { const f = beforeTakeover; beforeTakeover = null; f(rows); }
      out = rows.filter(r => matches(r, params));
      // SEC-006 (with the migration): the unique (customer, subscription) key holds for UPDATE too
      if (table === 'tokens' && seq) {
        const after = rows.map(r => (out.includes(r) ? { ...r, ...body } : r)).filter(r => r.stripe_subscription_id != null);
        const keys = after.map(r => `${r.stripe_customer_id}|${r.stripe_subscription_id}`);
        if (new Set(keys).size !== keys.length) {
          return new Response(JSON.stringify({ code: '23505', message: 'duplicate key value violates unique constraint "tokens_customer_subscription_key"', details: null, hint: null }), { status: 409, headers: { 'content-type': 'application/json' } });
        }
      }
      out.forEach(r => Object.assign(r, body));
    }
    else if (method === 'DELETE') { out = rows.filter(r => matches(r, params)); for (const r of out) rows.splice(rows.indexOf(r), 1); }
    else if (method === 'POST') {
      const conflict = u.searchParams.get('on_conflict');
      if (table === 'tokens' && beforeInsert) { const f = beforeInsert; beforeInsert = null; f(rows); }
      for (const b of [].concat(body)) {
        // SEC-006 (with the migration): unique (stripe_customer_id, stripe_subscription_id)
        if (table === 'tokens' && seq && b.stripe_subscription_id != null
            && rows.some(r => r.stripe_customer_id === b.stripe_customer_id && r.stripe_subscription_id === b.stripe_subscription_id)) {
          return new Response(JSON.stringify({ code: '23505', message: 'duplicate key value violates unique constraint "tokens_customer_subscription_key"', details: null, hint: null }), { status: 409, headers: { 'content-type': 'application/json' } });
        }
        if (table === 'tokens' && seq && b.stripe_sync_seq == null) b.stripe_sync_seq = 0;
        const hit = conflict && rows.find(r => r[conflict] != null && r[conflict] === b[conflict]);
        if (hit) { if (/merge-duplicates/.test(prefer)) { Object.assign(hit, b); out.push(hit); } continue; }
        const r = { id: nextId++, ...b }; rows.push(r); out.push(r);
      }
    } else throw new Error('fake PostgREST: unsupported method ' + method);
    return new Response(JSON.stringify(out.map(r => ({ ...r }))), { status: method === 'POST' ? 201 : 200, headers: { 'content-type': 'application/json' } });
  };
  return { tables, log, setAbsentColumns: cols => { absent = new Set(cols); }, row: cust => tables.tokens.find(r => r.stripe_customer_id === cust),
    setSyncedColumn: v => { syncedColumn = !!v; },
    setSeq: v => { seq = !!v; ticket = 0; ticketDown = false; },
    setTicketDown: v => { ticketDown = !!v; },
    onceBeforeInsert: f => { beforeInsert = f; },
    onceBeforeTakeover: f => { beforeTakeover = f; },   // a concurrent writer between the candidate lookup and the update by id   // a concurrent writer that lands just before the next insert
    setLedger: v => { ledger = !!v; ledgerRows.clear(); },
    ledger: ledgerRows };
}

// ── Stripe API subset ───────────────────────────────────────────────────────
export function fakeStripe() {
  const subs = new Map(), customers = new Map();
  const invoices = [];   // GET /v1/invoices?subscription=&status= (newest first, as Stripe lists)
  const calls = [];
  let fail = false;
  let hold = null;      // next response: READ when the request is sent, DELIVERED when the gate opens
  let unread = false;   // a hold is armed and its object has not been read yet
  function respond(p) {
    if (fail) return { status: 500, payload: { error: { type: 'api_error', message: 'offline fake: failure' } } };
    if (/^\/v1\/invoices(\?|$)/.test(p || '')) {
      const q = new URLSearchParams((p.split('?')[1]) || '');
      const data = invoices.filter(i => (!q.get('subscription') || i.subscription === q.get('subscription')) && (!q.get('status') || i.status === q.get('status')))
        .sort((a, b) => b.created - a.created).slice(0, Number(q.get('limit') || 10));
      return { status: 200, payload: { object: 'list', data: JSON.parse(JSON.stringify(data)), has_more: false, url: '/v1/invoices' } };
    }
    const m = /^\/v1\/(subscriptions|customers)\/([^/?]+)/.exec(p || '');
    const obj = m && (m[1] === 'subscriptions' ? subs : customers).get(decodeURIComponent(m[2]));
    if (fail) return { status: 500, payload: { error: { type: 'api_error', message: 'offline fake: failure' } } };
    if (!obj) return { status: 404, payload: { error: { type: 'invalid_request_error', code: 'resource_missing', message: 'offline fake: no such object' } } };
    return { status: 200, payload: JSON.parse(JSON.stringify(obj)) };
  }
  https.request = (opts, cb) => {
    const p = typeof opts === 'string' ? new URL(opts).pathname : opts.path;
    calls.push(p);
    const req = new EventEmitter();
    req.setTimeout = () => {}; req.write = () => {}; req.setHeader = () => {}; req.destroy = () => {};
    const deliver = ({ status, payload }) => {
      const res = new PassThrough();
      res.statusCode = status;
      res.headers = { 'request-id': 'req_offline', 'stripe-should-retry': 'false' };
      req.emit('response', res);
      res.end(JSON.stringify(payload));
    };
    const h = hold; hold = null;
    req.end = () => {
      if (h) { const snap = respond(p); unread = false; h.then(() => deliver(snap)); }
      else setImmediate(() => deliver(respond(p)));
    };
    setImmediate(() => req.emit('socket', { connecting: false }));
    return req;
  };
  return {
    subs, customers, calls, invoices,
    setFail: v => { fail = v; },
    // Race simulation: the next Stripe request reads the object now, but its
    // response arrives only when the returned release() is called.
    // The snapshot is taken when stripe-node sends the request (req.end), so
    // callers must wait for holdPending() to turn false BEFORE changing state.
    holdNext: () => { let release; hold = new Promise(r => { release = r; }); unread = true; return release; },
    holdPending: () => unread,          // true = the held request has not READ its object yet
    clearHold: () => { hold = null; unread = false; },
  };
}
