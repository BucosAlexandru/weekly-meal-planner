// Builds 02-migration.sql and 04-rollback.sql for V3-CAT2. The functions of V3-CAT1 that
// change are not copied by hand: each change is one named replacement of text that must be there.
//   node docs/autonomous/reports/staged/V3-CAT2/build.mjs
import fs from 'node:fs';

const dir = new URL('./', import.meta.url);
const read = p => fs.readFileSync(new URL(p, dir), 'utf8').replace(/\r\n/g, '\n');
const CAT1 = read('../V3-CAT1/02-migration.sql');
function original(name) {
  const at = CAT1.indexOf(`create or replace function public.${name}(`);
  if (at < 0) throw new Error('not found: ' + name);
  const open = CAT1.indexOf('as $$', at);
  return `${CAT1.slice(at, CAT1.indexOf('$$', open + 5))}$$;`;
}
const PATCH = {
  // the page shows the kitchen only where the database has it
  pc_cat_me: [["'test_account', public.pc_cat_is_test(auth.uid()))", "'test_account', public.pc_cat_is_test(auth.uid()), 'kitchen', true)"]],
  // up to 20 parts in a meal; from 0.1 g (salt, spices)
  pc_valid_meals: [['not between 1 and 10 then', 'not between 1 and 20 then'], ['not between 0.25 and 2000', 'not between 0.1 and 2000']],
  // a declared record is approved like a validated one, in the languages it has
  pc_cat_states: [["unnest(public.pc_cat_langs()) l", "unnest(case when i.data_state = 'DECLARED' then array(select jsonb_array_elements_text(i.content->'langs')) else public.pc_cat_langs() end) l"],
    ["min(g.data_state) = 'DATA_VALIDATED'", "bool_and(g.data_state in ('DATA_VALIDATED', 'DECLARED'))"]],
  // own records only for their author; the library (ingredients / products), the form and "only mine" as filters
  pc_cat_search: [['i.search\n      from public.pro_catalog_items i where case when i.synthetic then syn else reals end order', "i.search, i.grp, i.form, i.own\n      from public.pro_catalog_items i where case when i.synthetic then syn else reals end and (not i.own or (i.owner = auth.uid() and not i.archived)) order"],
    ["and (p_filter->>'category' is null", "and (p_filter->>'group' is null or c.grp = p_filter->>'group') and (p_filter->>'form' is null or c.form = p_filter->>'form') and (p_filter->'own' is distinct from 'true'::jsonb or c.own) and (p_filter->>'category' is null"],
    ["'data_state', p.data_state, 'status'", "'data_state', p.data_state, 'own', p.own, 'group', p.grp, 'form', p.form, 'brand', p.content->'brand', 'status'"]],
  pc_cat_item: [['declare i public.pro_catalog_items; s record; latest int;\nbegin\n  perform public.pc_cat_open();', `declare i public.pro_catalog_items; s record; latest int; m jsonb;
begin
  perform public.pc_cat_open();
  if p_id like 'mine-%' then
    m := public.pc_cat_mine(p_id, p_version);
    if m is null or (m->>'owner')::uuid is distinct from auth.uid() then perform public.pc_fail('not_found'); end if;
    return jsonb_build_object('ref', p_id || '@v' || (m->>'version'), 'latest', (select k.version from public.pro_kitchen k where 'mine-' || k.id = p_id), 'hash', null, 'status', m->'status', 'gates', '{}'::jsonb, 'approved_at', null,
      'values', public.pc_cat_values(auth.uid()), 'item', case when public.pc_cat_values(auth.uid()) then m - 'owner' - 'status' else m - 'owner' - 'status' - 'facts' end, 'reasons', '[]'::jsonb);
  end if;`], ['public.pc_cat_visible(i.synthetic)', 'public.pc_cat_sees(i.synthetic, i.own, i.owner, i.id)']],
  // own recipes are checked through their ingredients; allergens the client must avoid; declared records in their author's drafts
  pc_cat_compose: [['seen text[] := \'{}\'; vis boolean;', "seen text[] := '{}'; vis boolean; mine jsonb;"],
    ["    select * into i from public.pro_catalog_items t where t.id = m[1] and t.version = m[2]::int;\n    if not found or not public.pc_cat_visible(i.synthetic) then", `    if m[1] like 'mine-%' then
      mine := public.pc_cat_mine(m[1], m[2]::int);
      if mine is null or (mine->>'owner')::uuid is distinct from auth.uid() then perform public.pc_fail('catalog_unknown'); end if;
      if exists (select 1 from public.pro_kitchen k where 'mine-' || k.id = m[1] and k.version > m[2]::int) then perform public.pc_fail('catalog_old_version'); end if;
      if exists (select 1 from jsonb_array_elements(mine->'ingredients') g join public.pro_catalog_items t on t.id = regexp_replace(g->>'ref', '@v[0-9]+$', '') and t.version > substring(g->>'ref' from '@v([0-9]+)$')::int) then perform public.pc_fail('catalog_old_version'); end if;
      if mine->>'data_state' = 'IMPORTED' then perform public.pc_fail('catalog_not_eligible'); end if;
      if mine->>'status' in ('rejected', 'withdrawn') then perform public.pc_fail('catalog_refused'); end if;
      if not public.pc_cat_diet_ok(l, mine) then perform public.pc_fail('catalog_diet'); end if;
      if public.pc_cat_avoided(l, mine) then perform public.pc_fail('catalog_allergen'); end if;
      if q > 10 or q < 0.25 or q * 4 <> trunc(q * 4) then perform public.pc_fail('catalog_quantity'); end if;
      kcal := public.pc_cat_add(kcal, mine->'facts'->'energy_kcal', q); prot := public.pc_cat_add(prot, mine->'facts'->'protein_g', q);
      items := items || jsonb_build_array(jsonb_build_object('ref', x->>'ref', 'qty', trim_scale(q)));
      continue;
    end if;
    select * into i from public.pro_catalog_items t where t.id = m[1] and t.version = m[2]::int;
    if not found or not public.pc_cat_visible(i.synthetic) or (i.own and i.owner is distinct from auth.uid()) then`],
    ["if i.data_state <> 'DATA_VALIDATED' then", "if i.data_state not in ('DATA_VALIDATED', 'DECLARED') then"],
    ["if not public.pc_cat_diet_ok(l, i.content) then perform public.pc_fail('catalog_diet'); end if;", "if not public.pc_cat_diet_ok(l, i.content) then perform public.pc_fail('catalog_diet'); end if;\n    if public.pc_cat_avoided(l, i.content) then perform public.pc_fail('catalog_allergen'); end if;"],
    ['(q < 1 or q <> round(q, 1)) or i.kind = \'recipe\' and (q > 10 or', "(q < 0.1 or q <> round(q, 1)) or i.kind = 'recipe' and (q > 10 or q < 0.25 or"]],
  pc_cat_publish_check: [["for x in select distinct y->>'ref' from jsonb_each(p_meals) e, jsonb_array_elements(e.value->'items') y where e.value ? 'items' loop", "for x in select distinct z.ref from public.pc_cat_parts(array(select distinct y->>'ref' from jsonb_each(p_meals) e, jsonb_array_elements(e.value->'items') y where e.value ? 'items'), l.pro_id) z loop"],
    ["if not found then perform public.pc_fail('catalog_unknown'); end if;", "if not found or (i.own and i.owner is distinct from l.pro_id) then perform public.pc_fail('catalog_unknown'); end if;"],
    ["if not public.pc_cat_diet_ok(l, i.content) then perform public.pc_fail('catalog_diet'); end if;", "if not public.pc_cat_diet_ok(l, i.content) then perform public.pc_fail('catalog_diet'); end if;\n    if public.pc_cat_avoided(l, i.content) then perform public.pc_fail('catalog_allergen'); end if;"]],
  pc_cat_current: [['public.pc_cat_visible(i.synthetic)', 'public.pc_cat_sees(i.synthetic, i.own, i.owner, i.id)']],
  // nobody reviews their own record
  pc_cat_decide: [["  if not (public.pc_role_of(p_kind)", "  if i.own and i.owner = auth.uid() then perform public.pc_fail('own_not_reviewed_by_author'); end if;\n  if not (public.pc_role_of(p_kind)"], ["if i.data_state <> 'DATA_VALIDATED' then", "if i.data_state not in ('DATA_VALIDATED', 'DECLARED') then"]],
  pc_cat_queue: [['where case when y.synthetic then syn else reals end order by', 'where case when y.synthetic then syn else reals end and (not y.own or public.pc_cat_sees(y.synthetic, y.own, y.owner, y.id)) order by']],
  pc_cat_export: [["  return jsonb_build_object(\n", `  return jsonb_build_object(
    'own_ingredients', coalesce((select jsonb_agg(i.content order by i.id, i.version) from public.pro_catalog_items i where i.owner = auth.uid()), '[]'::jsonb),
    'kitchen', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'kind', k.kind, 'version', v.version, 'name', v.name, 'content', v.content, 'at', v.created_at) order by k.created_at, v.version) from public.pro_kitchen k join public.pro_kitchen_versions v on v.kitchen_id = k.id where k.owner = auth.uid()), '[]'::jsonb),
    'goals_about_me', coalesce((select jsonb_agg(jsonb_build_object('goals', g.goals, 'avoid', g.avoid, 'at', g.updated_at)) from public.pro_catalog_goals g join public.pro_links l on l.id = g.link_id where l.client_id = auth.uid()), '[]'::jsonb),
`]],
};
function patched(name) {
  let s = original(name);
  for (const [from, to] of PATCH[name]) {
    if (s.split(from).length !== 2) throw new Error(`${name}: expected once: ${from.slice(0, 70)}`);
    s = s.replace(from, () => to);
  }
  return `-- ${name}\n${s}`;
}
const names = Object.keys(PATCH), restored = [...names, 'pc_cat_plan', 'pc_cat_items_guard'];
const planRecords = original('pc_cat_plan').replace('function public.pc_cat_plan(', 'function public.pc_cat_plan_records(');
fs.writeFileSync(new URL('02-migration.sql', dir), read('main.part.sql').replace('-- @PATCHED@', () => [...names.map(patched), `-- pc_cat_plan of V3-CAT1 under another name\n${planRecords}`].join('\n\n')));
fs.writeFileSync(new URL('04-rollback.sql', dir), read('rollback.part.sql').replace('-- @RESTORED@', () => restored.map(n => `-- ${n}: as V3-CAT1\n${original(n)}`).join('\n\n')).replace('@NAMES@', restored.map(n => `'${n}'`).join(', ')));
console.log('wrote 02-migration.sql and 04-rollback.sql');
