// Builds 02-migration.sql and 04-rollback.sql for V3-CAT1.
//  * the approval journal is copied from journal.part.sql (tested on its own in tests/pro-catalog);
//  * the rollback restores pc_valid_meals, pc_save_plan and pc_publish verbatim from V3-F3.
//   node docs/autonomous/reports/staged/V3-CAT1/build.mjs
import fs from 'node:fs';

const dir = new URL('./', import.meta.url);
const read = p => fs.readFileSync(new URL(p, dir), 'utf8').replace(/\r\n/g, '\n');
const F3 = read('../V3-F3/02-migration.sql');
function restore(name) {
  const at = F3.indexOf(`create or replace function public.${name}(`);
  if (at < 0) throw new Error('not found: ' + name);
  const open = F3.indexOf('as $$', at), end = F3.indexOf('$$;', open + 5);
  return `-- ${name}: as V3-F3\n${F3.slice(at, end + 3)}`;
}
fs.writeFileSync(new URL('02-migration.sql', dir), read('main.part.sql').replace('-- @JOURNAL@', () => read('journal.part.sql').trim()));
fs.writeFileSync(new URL('04-rollback.sql', dir), read('rollback.part.sql').replace('-- @RESTORED@', () => ['pc_valid_meals', 'pc_save_plan', 'pc_publish'].map(restore).join('\n\n')));
console.log('wrote 02-migration.sql and 04-rollback.sql');
