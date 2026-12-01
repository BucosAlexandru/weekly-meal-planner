// PR-001: DOM glue of the unlisted /pro/ prototype. The planning logic is in
// /js/pro.js (pure, tested). Everything stays in this browser: no fetch to
// any API, no analytics, no accounts. PDF = the browser's print dialog.
import { PRO_KEY, normalizeClient, parseClients, serializeClients, proPool, planWeek, dayTotals, swapOptions, swapMeal, pctDiff } from '/js/pro.js';

const $ = id => document.getElementById(id);
const DAYS = ['Luni', 'Marți', 'Miercuri', 'Joi', 'Vineri', 'Sâmbătă', 'Duminică'];
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nameOf = r => (r.name && (r.name.ro || r.name.en)) || String(r.id);

let recipes = null;
let clients = [];
let current = null;   // normalized client
let pool = [];
let week = [];

function loadClients() {
  try { clients = parseClients(localStorage.getItem(PRO_KEY)); } catch (_) { clients = []; }
  const sel = $('pro-clients');
  sel.innerHTML = '<option value="">— client nou —</option>' + clients.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
}
function saveClients() {
  try { localStorage.setItem(PRO_KEY, serializeClients(clients)); } catch (_) { /* storage unavailable */ }
}
function fillForm(c) {
  $('pro-name').value = c ? c.name : '';
  $('pro-kcal').value = c ? c.kcal : '';
  $('pro-protein').value = c ? c.protein : '';
  document.querySelectorAll('input[name="diet"]').forEach(b => { b.checked = !!(c && c.diets.includes(b.value)); });
  $('pro-delete').hidden = !c;
}

async function ensureRecipes() {
  if (!recipes) recipes = (await import('/js/recipe-packs/ro.js')).recipes;
  return recipes;
}

function render() {
  $('pro-plan').hidden = false;
  $('pro-plan-name').textContent = current.name;
  $('pro-targets').textContent = `Ținte prânz + cină: ${current.kcal} kcal · ${current.protein} g proteine pe zi`
    + (current.diets.length ? ` · ${current.diets.join(', ')}` : '');
  const empty = week.reduce((n, d) => n + (d.lunch ? 0 : 1) + (d.dinner ? 0 : 1), 0);
  $('pro-shortage').hidden = !empty;
  $('pro-shortage').textContent = empty
    ? `Doar ${pool.length} rețete respectă restricțiile: ${empty} mese rămân goale. Restricțiile nu sunt relaxate.` : '';
  $('pro-days').innerHTML = week.map((d, i) => {
    const t = dayTotals(d);
    const meal = (slot, label) => {
      const r = d[slot];
      return `<div class="pro-meal"><span class="pro-meal-kind">${label}</span>`
        + (r ? `<span class="pro-meal-name">${esc(nameOf(r))}</span><span class="pro-meal-nut">${r.nutrition.cal} kcal · ${r.nutrition.prot} g proteine</span>`
          : '<span class="pro-meal-name pro-empty">—</span>')
        + `<button type="button" class="pro-link no-print" data-swap="${i}:${slot}">Schimbă</button></div>`;
    };
    const k = pctDiff(t.kcal, current.kcal), p = pctDiff(t.protein, current.protein);
    const sign = v => (v > 0 ? `+${v}` : `${v}`);
    return `<article class="pro-day"><h3>${DAYS[i]}</h3>${meal('lunch', 'Prânz')}${meal('dinner', 'Cină')}
      <p class="pro-total">Total: <strong>${t.kcal} kcal</strong> (${sign(k)}%) · <strong>${t.protein} g</strong> proteine (${sign(p)}%)</p></article>`;
  }).join('');
}

function openSwap(dayIdx, slot) {
  const opts = swapOptions(pool, week, dayIdx, slot, current, 6);
  $('pro-swap-list').innerHTML = opts.length
    ? opts.map((r, k) => `<button type="button" class="pro-swap-item" data-k="${k}">${esc(nameOf(r))}<small>${r.nutrition.cal} kcal · ${r.nutrition.prot} g</small></button>`).join('')
    : '<p>Nu mai sunt rețete care respectă restricțiile.</p>';
  $('pro-swap').hidden = false;
  $('pro-swap-list').onclick = e => {
    const b = e.target.closest('.pro-swap-item');
    if (!b) return;
    week = swapMeal(week, dayIdx, slot, opts[Number(b.dataset.k)]);
    closeSwap();
    render();
  };
  const first = $('pro-swap-list').querySelector('button');
  if (first) first.focus();
}
function closeSwap() { $('pro-swap').hidden = true; }

$('pro-clients').addEventListener('change', e => fillForm(clients.find(c => c.id === e.target.value) || null));
$('pro-delete').addEventListener('click', () => {
  const id = $('pro-clients').value;
  clients = clients.filter(c => c.id !== id);
  saveClients(); loadClients(); fillForm(null);
});
$('pro-form').addEventListener('submit', async e => {
  e.preventDefault();
  const id = $('pro-clients').value || `c-${Date.now().toString(36)}`;
  const c = normalizeClient({
    id, name: $('pro-name').value, kcal: $('pro-kcal').value, protein: $('pro-protein').value,
    diets: [...document.querySelectorAll('input[name="diet"]:checked')].map(b => b.value),
  });
  const err = $('pro-form-error');
  if (!c) { err.hidden = false; err.textContent = 'Completează numele, kcal (300–4000) și proteinele (5–300 g).'; return; }
  err.hidden = true;
  clients = [...clients.filter(x => x.id !== c.id), c];
  saveClients(); loadClients(); $('pro-clients').value = c.id; $('pro-delete').hidden = false;
  current = c;
  pool = proPool(await ensureRecipes(), c);
  week = planWeek(pool, c);
  render();
  $('pro-plan').scrollIntoView({ block: 'start' });
});
$('pro-days').addEventListener('click', e => {
  const b = e.target.closest('[data-swap]');
  if (!b) return;
  const [d, slot] = b.dataset.swap.split(':');
  openSwap(Number(d), slot);
});
$('pro-swap-close').addEventListener('click', closeSwap);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('pro-swap').hidden) closeSwap(); });
$('pro-print').addEventListener('click', () => window.print());

loadClients();
