// Publishes the example week on a running pro-local-server, through its real /api handlers.
//   node scripts/dev/pro-local-server.mjs 4390   and then
//   node scripts/dev/pro-week-publish.mjs [base url] [monday]   → { sessions, link, week } as JSON
import { weekOf } from '../../public/js/household-core.js';
import { recipes } from '../../public/js/recipe-packs/ro.js';
import { demoMeals } from './pro-week-demo.mjs';

const base = process.argv[2] || 'http://127.0.0.1:4390', week = process.argv[3] || weekOf(new Date());
const team = await (await fetch(`${base}/__test/demo`)).json();
const post = async body => {
  const r = await fetch(`${base}/api/pro-clients`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${team.sessions.pro.access_token}` }, body: JSON.stringify({ id: team.link, ...body }) });
  if (r.status !== 200) throw new Error(`${body.action}: ${r.status} ${await r.text()}`);
};
await post({ action: 'rename', label: 'Client Exemplu (fictiv)' });
await post({ action: 'targets', kcal: 780, protein: 55 });
await post({ action: 'save_plan', week, meals: demoMeals(recipes, 'ro') });
await post({ action: 'publish', week });
console.log(JSON.stringify({ sessions: team.sessions, link: team.link, week }));
