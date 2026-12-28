// Test helper (not a test file): FICTITIOUS catalogue records and a synthetic
// review team on the staged V3-CAT1 migration (PGlite). Every account is at a
// reserved address and every record starts with "TEST": none of this is, or can
// be shown as, a real professional approval.
import { addPro, addUser } from './household-pg.mjs';
import { syntheticItems, canonical } from '../../../scripts/dev/pro-catalog-synthetic.mjs';

export const h = n => String(n).repeat(64).slice(0, 64);           // a fake SHA-256 (hex)
export const LANGS14 = 'ro,en,es,fr,de,pt,ru,ar,zh,ja,hi,tr,it,ko';
export async function as(db, who, sql, params = []) {
  const role = who === 'anon' ? 'anon' : who === 'service' ? 'service_role' : 'authenticated';
  return db.transaction(async tx => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(role === 'authenticated' ? { sub: who, role } : { role })]);
    await tx.exec(`set local role ${role}`);
    return tx.query(sql, params);
  });
}
export const val = async (db, who, sql, params) => Object.values((await as(db, who, sql, params)).rows[0] ?? {})[0];
export const importItems = (db, items) => val(db, 'service', `select public.pc_cat_import($1::jsonb)`, [JSON.stringify(items.map(canonical))]);
export const admin = (db, who, action, p) => val(db, who, `select public.pc_cat_admin($1, $2::jsonb)`, [action, JSON.stringify(p)]);
export const review = (db, who, id) => val(db, who, `select public.pc_cat_review($1)`, [id]);
export const CHECKS = {
  text_reading: { names_ok: true, meaning_ok: true, no_claims: true },
  kitchen_report: { cooked_by_me: true, steps_ok: true, safe_ok: true, final_grams: [400, 410] },
  approval: { identity_ok: true, values_ok: true, sources_ok: true, allergens_ok: true, no_conflict: true },
};
export async function decide(db, who, id, kind, outcome = 'approved', { checks = CHECKS[kind], note = null, version, hash } = {}) {
  const c = (await db.query(`select version, content_hash from public.pro_catalog_items where id = $1 order by version desc limit 1`, [id])).rows[0];
  return val(db, who, `select public.pc_cat_decide($1, $2::int, $3, $4, $5, $6::jsonb, $7)`, [id, version ?? c.version, hash ?? c.content_hash, kind, outcome, JSON.stringify(checks), note]);
}
const inAYear = () => new Date(Date.now() + 360 * 864e5).toISOString().slice(0, 10);
export const enrol = async (db, ids, email, role, extra = {}) => {
  const seq = await admin(db, ids.registrar.id, 'register', { email, role, languages: role === 'reader' ? LANGS14 : null, method: 'id_document_seen', identity_hash: h('b'), registry_hash: role === 'professional' ? h('c') : null,
    valid_until: inAYear(), full_name: `TEST ${role}`, ...(role === 'professional' ? { profession: 'TEST profession', registry_body: 'TEST register', registry_number: 'TEST-1' } : {}), ...extra });
  await admin(db, ids.founder.id, 'confirm', { of: Number(seq) });
  return Number(seq);
};
/** The whole synthetic cast: professional + client (linked), founder, registrar, reader, test cook, expert. */
export async function catalogTeam(db, { items = syntheticItems(), consents = ['targets', 'restrictions', 'feedback', 'adherence'] } = {}) {
  const ids = {};
  const user = async (key, email) => { ids[key] = { id: await addUser(db, email), email }; };
  ids.pro = { id: await addPro(db, 'cat-pro@example.test', { name: 'TEST Dietetician' }), email: 'cat-pro@example.test' };
  await db.query(`insert into public.pro_legacy_a1 (user_id) values ($1)`, [ids.pro.id]);
  for (const k of ['client', 'founder', 'registrar', 'reader', 'tester', 'expert']) await user(k, `cat-${k}@example.test`);
  ids.link = await val(db, ids.pro.id, `select public.pc_invite('cat-client@example.test', 'TEST Client', $1::text[], $2, 7)`, [consents, h('a')]);
  await as(db, ids.client.id, `select public.pc_accept($1, $2::text[])`, [h('a'), consents]);
  await db.query(`insert into public.pro_catalog_founder (user_id) values ($1)`, [ids.founder.id]);
  await importItems(db, items);
  await admin(db, ids.founder.id, 'name_registrar', { email: ids.registrar.email });
  for (const [k, role] of [['reader', 'reader'], ['tester', 'tester'], ['expert', 'professional']]) ids[k].seq = await enrol(db, ids, ids[k].email, role);
  ids.week = (await db.query(`select date_trunc('week', current_date)::date::text d`)).rows[0].d;
  return { ids };
}
/** Every gate a record needs, by three different synthetic people. */
export async function approve(db, ids, id) {
  await decide(db, ids.reader.id, id, 'text_reading');
  if (id.startsWith('test-recipe')) await decide(db, ids.tester.id, id, 'kitchen_report');
  return decide(db, ids.expert.id, id, 'approval');
}
