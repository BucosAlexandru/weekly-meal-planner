// Test helper (not a test file): a local stand-in for a Supabase project, on the
// in-memory PostgreSQL of household-pg.mjs. It answers the HTTP calls that
// supabase-js makes (PostgREST, Auth, Storage), so the REAL API handlers run
// unchanged against the REAL staged migrations, roles and RLS included. Used by
// tests/account/pro-occupations-api.test.mjs and scripts/dev/pro-local-server.mjs.
// Only the subset our handlers use; anything else fails loudly. No network.
import crypto from 'node:crypto';

const json = (status, body, headers = {}) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const ident = s => { if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw new Error('fake PostgREST: identifier ' + s); return `"${s}"`; };
const OPS = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' };

export function supaLocal(db, { base = 'http://127.0.0.1:9', serviceKey = 'offline-test-placeholder' } = {}) {
  const sessions = new Map();   // access token → { id, email, refresh }
  const codes = new Map();      // email → code
  const objects = new Map();    // storage path → { bytes, type }
  const calls = [];
  const typeCache = new Map();

  async function columnTypes(table) {
    if (!typeCache.has(table)) {
      const r = await db.query(`select a.attname n, format_type(a.atttypid, a.atttypmod) t from pg_attribute a where a.attrelid = to_regclass($1) and a.attnum > 0 and not a.attisdropped`, [`public.${table}`]);
      if (!r.rows.length) return null;
      typeCache.set(table, new Map(r.rows.map(x => [x.n, x.t])));
    }
    return typeCache.get(table);
  }
  const param = (v, type) => (v === null || v === undefined ? null : /json/.test(type) ? JSON.stringify(v) : v);

  async function asRole(token, fn) {
    const s = sessions.get(token);
    const claims = token === serviceKey ? { role: 'service_role' } : s ? { sub: s.id, role: 'authenticated' } : null;
    if (!claims) return json(401, { code: 'PGRST301', message: 'JWT invalid' });
    try {
      return await db.transaction(async tx => {
        await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
        await tx.exec(`set local role ${claims.role}`);
        return fn(tx);
      });
    } catch (e) { return json(e.code === '42501' ? 403 : 400, { code: e.code || 'XX000', message: e.message, details: null, hint: null }); }
  }

  async function rest(u, method, headers, body, token) {
    const name = u.pathname.slice('/rest/v1/'.length);
    if (name.startsWith('rpc/')) {
      const fn = name.slice(4); ident(fn);
      const keys = Object.keys(body || {});
      const sig = await db.query(`select p.proargnames n, p.prorettype::regtype::text r, array(select format_type(t, null) from unnest(p.proargtypes) t) t from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = $1`, [fn]);
      const f = sig.rows.find(r => keys.every(k => (r.n || []).includes(k)));
      if (!f) return json(404, { code: 'PGRST202', message: `Could not find the function public.${fn}` });
      const types = keys.map(k => f.t[f.n.indexOf(k)]);
      return asRole(token, async tx => {
        const sql = `public.${fn}(${keys.map((k, i) => `${ident(k)} => $${i + 1}::${types[i]}`).join(', ')})`;
        const args = keys.map((k, i) => param(body[k], types[i]));
        if (f.r === 'void') { await tx.query(`select ${sql}`, args); return new Response(null, { status: 204 }); }
        return json(200, (await tx.query(`select to_jsonb(${sql}) r`, args)).rows[0]?.r ?? null);
      });
    }
    const types = await columnTypes(name);
    if (!types) return json(404, { code: 'PGRST205', message: `Could not find the table 'public.${name}'` });
    const args = []; const bind = (v, t) => { args.push(v); return `$${args.length}::${t}`; };
    const where = [];
    for (const [k, raw] of u.searchParams) {
      if (['select', 'order', 'limit', 'on_conflict', 'columns'].includes(k)) continue;
      if (k === 'or') {   // a flat or=(col.op.value,…) — what the API sends (no nesting)
        const parts = [];
        for (const item of raw.replace(/^\(|\)$/g, '').split(',')) {
          const [c, op, ...r] = item.split('.'); const v = r.join('.');
          if (!types.has(c)) return json(400, { code: '42703', message: `column ${c} does not exist` });
          if (OPS[op]) parts.push(`${ident(c)} ${OPS[op]} ${bind(v, types.get(c))}`);
          else if (op === 'is' && v === 'null') parts.push(`${ident(c)} is null`);
          else throw new Error('fake PostgREST: or filter ' + raw);
        }
        where.push(`(${parts.join(' or ')})`);
        continue;
      }
      if (!types.has(k)) return json(400, { code: '42703', message: `column ${k} does not exist` });
      const [op, ...r] = raw.split('.'); const v = r.join('.');
      if (OPS[op]) where.push(`${ident(k)} ${OPS[op]} ${bind(v, types.get(k))}`);
      else if (op === 'is' && v === 'null') where.push(`${ident(k)} is null`);
      else if (op === 'in') { const list = v.slice(1, -1).split(',').filter(Boolean).map(x => x.replace(/^"|"$/g, '')); where.push(`${ident(k)} = any(${bind(list, types.get(k) + '[]')})`); }
      else throw new Error('fake PostgREST: filter ' + raw);
    }
    const cond = where.length ? ` where ${where.join(' and ')}` : '';
    const select = (u.searchParams.get('select') || '*').split(',').map(c => c.trim()).filter(Boolean).map(c => (c === '*' ? '*' : ident(c))).join(', ');
    const prefer = headers.get('prefer') || '';
    const t = `public.${ident(name)}`;
    const one = (headers.get('accept') || '').includes('vnd.pgrst.object');
    const rowsOut = rows => (one ? (rows.length === 1 ? json(200, rows[0]) : json(406, { code: 'PGRST116', message: 'not one row' })) : json(200, rows));
    return asRole(token, async tx => {
      if (method === 'HEAD') {
        const n = (await tx.query(`select count(*)::int n from ${t}${cond}`, args)).rows[0].n;
        return new Response(null, { status: 200, headers: { 'content-range': `*/${n}` } });
      }
      if (method === 'GET') {
        const order = u.searchParams.get('order');
        const ob = order ? ` order by ${order.split(',').map(o => { const [c, dir] = o.split('.'); return `${ident(c)} ${dir === 'desc' ? 'desc' : 'asc'}`; }).join(', ')}` : '';
        const lim = u.searchParams.get('limit') ? ` limit ${Number(u.searchParams.get('limit'))}` : '';
        return rowsOut((await tx.query(`select to_jsonb(q) r from (select ${select} from ${t}${cond}${ob}${lim}) q`, args)).rows.map(r => r.r));
      }
      const ret = prefer.includes('return=representation');
      const finish = r => (ret ? rowsOut(r.rows.map(x => x.r)) : new Response(null, { status: method === 'POST' ? 201 : 204 }));
      // the changed rows as JSON, read after the statement's triggers
      const returning = ret ? ` returning to_jsonb(${ident(name)}.*) r` : '';
      if (method === 'POST') {
        const list = Array.isArray(body) ? body : [body];
        const cols = [...new Set(list.flatMap(Object.keys))];
        const values = list.map(row => `(${cols.map(c => (c in row ? bind(param(row[c], types.get(c)), types.get(c)) : 'default')).join(', ')})`).join(', ');
        let conflict = '';
        if (prefer.includes('resolution=')) {
          const key = (u.searchParams.get('on_conflict') || '').split(',').map(ident).join(', ');
          conflict = prefer.includes('ignore-duplicates') ? ` on conflict (${key}) do nothing` : ` on conflict (${key}) do update set ${cols.map(c => `${ident(c)} = excluded.${ident(c)}`).join(', ')}`;
        }
        return finish(await tx.query(`insert into ${t} (${cols.map(ident).join(', ')}) values ${values}${conflict}${returning}`, args));
      }
      if (!where.length) throw new Error('fake PostgREST: change without a filter');
      if (method === 'PATCH' && !Object.keys(body).length) return finish({ rows: [] });   // PostgREST: an empty change is a no-op
      if (method === 'PATCH') return finish(await tx.query(`update ${t} set ${Object.keys(body).map(c => `${ident(c)} = ${bind(param(body[c], types.get(c)), types.get(c))}`).join(', ')}${cond}${returning}`, args));
      if (method === 'DELETE') return finish(await tx.query(`delete from ${t}${cond}${returning}`, args));
      throw new Error('fake PostgREST: method ' + method);
    });
  }

  function session(user) {
    const at = `at_${crypto.randomBytes(12).toString('hex')}`; const rt = `rt_${crypto.randomBytes(12).toString('hex')}`;
    sessions.set(at, { ...user, refresh: rt });
    return { access_token: at, token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: rt, user: { ...user, aud: 'authenticated', role: 'authenticated' } };
  }
  const userBy = async (col, v) => (await db.query(`select id, email from auth.users where ${col} = $1`, [v])).rows[0] || null;
  async function login(email) {
    const e = email.toLowerCase();
    let user = await userBy('email', e);
    if (!user) { await db.query(`insert into auth.users (id, email) values ($1, $2)`, [crypto.randomUUID(), e]); user = await userBy('email', e); }
    return session(user);
  }

  async function auth(u, method, headers, body, token) {
    const p = u.pathname.slice('/auth/v1'.length);
    if (p === '/user') { const s = sessions.get(token); return s && await userBy('id', s.id) ? json(200, { id: s.id, email: s.email, aud: 'authenticated', role: 'authenticated' }) : json(401, { code: 401, msg: 'bad jwt' }); }
    if (p === '/otp') { codes.set(body.email, String(crypto.randomInt(100000, 999999))); return json(200, {}); }
    if (p === '/verify') {
      if (!codes.has(body.email) || codes.get(body.email) !== body.token) return json(403, { code: 403, error_code: 'otp_expired', msg: 'invalid' });
      codes.delete(body.email); return json(200, await login(body.email));
    }
    if (p === '/token' && u.searchParams.get('grant_type') === 'refresh_token') {
      const old = [...sessions].find(([, s]) => s.refresh === body.refresh_token);
      if (!old) return json(400, { code: 400, error_code: 'refresh_token_not_found', msg: 'invalid' });
      sessions.delete(old[0]); return json(200, session({ id: old[1].id, email: old[1].email }));
    }
    if (p === '/logout') { const s = sessions.get(token); if (s) for (const [k, v] of sessions) if (v.id === s.id) sessions.delete(k); return new Response(null, { status: 204 }); }
    const adm = /^\/admin\/users\/([0-9a-f-]{36})$/.exec(p);
    if (adm && token === serviceKey) {
      const user = await userBy('id', adm[1]);
      if (!user) return json(404, { code: 404, msg: 'User not found' });
      if (method === 'DELETE') { await db.query(`delete from auth.users where id = $1`, [adm[1]]); return json(200, {}); }
      return json(200, user);
    }
    throw new Error('fake Auth: ' + method + ' ' + p);
  }

  async function storage(u, method, headers, init, token) {
    const p = decodeURIComponent(u.pathname.slice('/storage/v1'.length));
    let m = /^\/object\/upload\/sign\/pro-documents\/(.+)$/.exec(p);
    if (m && method === 'POST' && token === serviceKey) return json(200, { url: `/object/upload/sign/pro-documents/${m[1]}?token=up` });
    if (m && method === 'PUT') {                                  // the browser's upload, with the one-time link
      if (u.searchParams.get('token') !== 'up') return json(400, { message: 'bad token' });
      objects.set(m[1], { bytes: new Uint8Array(await new Response(init.body).arrayBuffer()), type: headers.get('content-type') });
      return json(200, { Key: m[1] });
    }
    m = /^\/object\/sign\/pro-documents\/(.+)$/.exec(p);
    if (m && method === 'POST' && token === serviceKey) return json(200, { signedURL: `/object/sign/pro-documents/${m[1]}?token=dl` });
    if (m && method === 'GET' && u.searchParams.get('token') === 'dl') { const o = objects.get(m[1]); return o ? new Response(o.bytes, { status: 200, headers: { 'content-type': o.type || 'application/octet-stream' } }) : json(404, {}); }
    m = /^\/object\/(?:authenticated\/)?pro-documents\/(.+)$/.exec(p);
    if (m && method === 'GET' && token === serviceKey) { const o = objects.get(m[1]); return o ? new Response(o.bytes, { status: 200 }) : json(400, { statusCode: '404', error: 'not_found', message: 'Object not found' }); }
    if (p === '/object/pro-documents' && method === 'DELETE' && token === serviceKey) { const { prefixes } = JSON.parse(init.body); prefixes.forEach(x => objects.delete(x)); return json(200, prefixes.map(n => ({ name: n }))); }
    if (p === '/object/list/pro-documents' && method === 'POST' && token === serviceKey) { const { prefix } = JSON.parse(init.body); return json(200, [...objects.keys()].filter(k => k.startsWith(prefix + '/')).map(k => ({ name: k.slice(prefix.length + 1), id: k }))); }
    throw new Error('fake Storage: ' + method + ' ' + p);
  }

  /** fetch() for anything under `base`; other addresses are refused. */
  async function fetchLocal(url, init = {}) {
    if (!String(url).startsWith(base + '/')) throw new Error('blocked non-local fetch ' + url);
    const u = new URL('http://local' + String(url).slice(base.length));
    const headers = new Headers(init.headers);
    const method = (init.method || 'GET').toUpperCase();
    const token = (headers.get('authorization') || '').replace(/^Bearer /, '');
    if (u.pathname.startsWith('/storage/v1/')) return storage(u, method, headers, init, token);
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ method, path: u.pathname, query: decodeURIComponent(u.search), body, as: token === serviceKey ? 'service' : sessions.has(token) ? 'user' : 'none' });
    if (u.pathname.startsWith('/rest/v1/')) return rest(u, method, headers, body, token);
    if (u.pathname.startsWith('/auth/v1/')) return auth(u, method, headers, body, token);
    throw new Error('fake Supabase: ' + u.pathname);
  }
  return { fetch: fetchLocal, login, sessions, codes, objects, calls, base, serviceKey };
}
