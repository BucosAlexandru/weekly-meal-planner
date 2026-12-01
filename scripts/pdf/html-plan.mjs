// PDF-002 — Arabic (RTL) plan document as HTML for the browser-engine route
// (owner 2026-11-22: HTML → PDF through Chromium/Edge, which shapes Arabic with
// HarfBuzz, applies the Unicode bidi algorithm and writes a logical-order text
// layer — the three things @react-pdf could not do). Uses the same plan object
// as api/generate-pdf.js (buildPlan / scripts/pdf/fixture-plan.mjs).
//
// Font: DejaVu Sans 2.37 (scripts/pdf/fonts, Bitstream Vera licence +
// public-domain changes, LICENSE-DejaVu.txt), embedded as a web font so the
// output never depends on fonts installed on the machine (same on Windows and
// Linux). Chosen on 2026-11-23 against the Tahoma reference (same Chromium,
// same 466 Arabic words): its shaped glyphs map one-to-one to characters, so
// Chromium writes a clean logical-order text layer (copy / search /
// extraction). Noto Sans Arabic and Noto Naskh Arabic build letters from
// skeleton + dot glyphs and produce a broken text layer (words split) —
// do not switch back without re-running tests/pdf/arabic-html.test.mjs. `probe: true` adds a layout self-check that
// reports overlapping text boxes and horizontal overflow (read via --dump-dom).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const FONT_DIR = path.join(ROOT, 'scripts/pdf/fonts');
const font = f => fs.readFileSync(path.join(FONT_DIR, f)).toString('base64');
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// numbers / Latin runs inside RTL text are isolated, so bidi never reorders them
const iso = s => `<bdi>${esc(s)}</bdi>`;

const PROBE = `
<script>
(function () {
  const els = [...document.querySelectorAll('h1,h2,h3,p,li,td,th,.stat,.meta,.qty')].filter(e => e.offsetParent !== null && e.textContent.trim());
  const pageW = document.documentElement.clientWidth;
  const boxes = [];
  for (const e of els) for (const r of e.getClientRects()) boxes.push({ e, r });
  const overlaps = []; const overflow = [];
  for (const b of boxes) if (b.r.left < -0.5 || b.r.right > pageW + 0.5) overflow.push(b.e.textContent.trim().slice(0, 40));
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j];
    if (a.e.contains(b.e) || b.e.contains(a.e)) continue;
    const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
    const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
    if (w > 1 && h > 1) overlaps.push([a.e.textContent.trim().slice(0, 30), b.e.textContent.trim().slice(0, 30)]);
  }
  const heads = [...document.querySelectorAll('h1,h2,h3')].map(h => getComputedStyle(h).textAlign);
  // shopping list: checkbox, name and quantity on one line, quantity close to the name
  const shop = [...document.querySelectorAll('.items li')].map(li => {
    const name = li.querySelector('span:not(.qty)').getBoundingClientRect();
    const q = li.querySelector('.qty'); const box = getComputedStyle(li, '::before');
    const r = q && q.getBoundingClientRect();
    return { checkbox: box.content === '""' && parseFloat(box.width) > 5 && box.borderTopStyle === 'solid', sameLine: !r || Math.abs((r.top + r.bottom) / 2 - (name.top + name.bottom) / 2) < 6, gap: r ? Math.round(name.left - r.right) : 0 };
  });
  const rep = { dir: document.documentElement.dir, direction: getComputedStyle(document.body).direction, textBoxes: boxes.length, overlaps, overflow, headingAlign: [...new Set(heads)],
    shop: { items: shop.length, withoutCheckbox: shop.filter(s => !s.checkbox).length, notSameLine: shop.filter(s => !s.sameLine).length, maxGapPx: Math.max(0, ...shop.map(s => s.gap)) } };
  const pre = document.createElement('pre'); pre.id = 'layout-report'; pre.textContent = JSON.stringify(rep); document.body.appendChild(pre);
})();
</script>`;

export function renderPlanHtml(plan, { probe = false } = {}) {
  // ar only (PDF-002): the other 13 locales keep the @react-pdf route unchanged
  if (plan?.lang !== 'ar') throw new Error(`renderPlanHtml: ar only (got "${plan?.lang}")`);
  const L = plan.labels;
  const meals = plan.days.flatMap(d => [d.lunch, d.dinner]).filter(Boolean);
  const cuisines = new Set(meals.map(m => m.cuisine).filter(Boolean)).size;
  const avg = meals.length ? Math.round(meals.reduce((a, m) => a + (m.time || 0), 0) / meals.length) : 0;
  const card = (kind, m) => m ? `
    <section class="card">
      <h3><span class="kind">${esc(kind)}</span> ${esc(m.name)}</h3>
      <p class="meta">${iso(m.time)} ${esc(L.minTotal)} · ${iso(m.servings)} ${esc(L.servingsWord)} · ${iso(m.cost)}</p>
      <p class="sub">${esc(L.ingredients)}</p>
      <ul>${(m.ingredientsFull || m.ingredients || []).map(i => `<li>${esc(i)}</li>`).join('')}</ul>
    </section>` : '';
  return `<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${esc(plan.title)}</title>
<style>
@font-face { font-family: 'PlanSans'; src: url(data:font/ttf;base64,${font('DejaVuSans.ttf')}) format('truetype'); font-weight: 400; }
@font-face { font-family: 'PlanSans'; src: url(data:font/ttf;base64,${font('DejaVuSans-Bold.ttf')}) format('truetype'); font-weight: 700; }
@page { size: A4; margin: 14mm 14mm 16mm 14mm; }
html, body { font-family: 'PlanSans'; color: #1f2937; font-size: 10.5pt; line-height: 1.55; }
body { margin: 0; direction: rtl; text-align: start; }
h1 { font-size: 22pt; margin: 0 0 4mm; color: #14532d; }
h2 { font-size: 15pt; margin: 8mm 0 3mm; color: #14532d; border-bottom: 1px solid #d1d5db; padding-bottom: 1.5mm; break-after: avoid; }
h3 { font-size: 12pt; margin: 0 0 1.5mm; }
.week { color: #4b5563; margin: 0 0 5mm; }
.stats { display: flex; gap: 4mm; flex-wrap: wrap; }
.stat { border: 1px solid #d1d5db; border-radius: 3mm; padding: 2mm 4mm; min-width: 26mm; }
.stat b { display: block; font-size: 15pt; }
table { width: 100%; border-collapse: collapse; }
th, td { border-bottom: 1px solid #e5e7eb; padding: 1.6mm 2mm; text-align: start; vertical-align: top; }
th { background: #f0fdf4; }
.card { border: 1px solid #e5e7eb; border-radius: 3mm; padding: 3mm 4mm; margin: 0 0 4mm; break-inside: avoid; }
.kind { color: #15803d; }
.meta { color: #6b7280; margin: 0 0 1.5mm; font-size: 9.5pt; }
.sub { font-weight: 700; margin: 1mm 0; }
ul { margin: 0; padding-inline-start: 6mm; }
li { margin: 0 0 0.6mm; unicode-bidi: plaintext; }
.group { break-inside: avoid; margin: 0 0 4mm; }
/* shopping list: checkbox · name · quantity, kept together in a readable width
   (the checkbox is a CSS box, not a glyph — nothing is added to the text layer) */
.items { list-style: none; padding: 0; max-width: 125mm; }
.items li { display: grid; grid-template-columns: 3.4mm 1fr auto; column-gap: 3mm; align-items: baseline; padding: 0.5mm 0; border-bottom: 1px dotted #e5e7eb; }
.items li::before { content: ''; width: 3mm; height: 3mm; border: 1px solid #6b7280; border-radius: 0.6mm; align-self: center; }
.qty { color: #374151; white-space: nowrap; }
/* a day heading never ends a page alone: it is kept with its first card */
.day { break-inside: avoid; }
.tip { background: #f9fafb; border-inline-start: 3px solid #15803d; padding: 2mm 3mm; margin: 0 0 4mm; }
.daybreak { break-before: page; }
</style></head><body>
<h1>${esc(plan.title)}</h1>
<p class="week">${esc(plan.weekLabel)}</p>
<div class="stats">
  <div class="stat"><b>${iso(plan.days.length)}</b>${esc(L.stats.days)}</div>
  <div class="stat"><b>${iso(meals.length)}</b>${esc(L.stats.meals)}</div>
  <div class="stat"><b>${iso(avg)}</b>${esc(L.stats.avg)}</div>
  ${cuisines ? `<div class="stat"><b>${iso(cuisines)}</b>${esc(L.stats.cuisines)}</div>` : ''}
  <div class="stat"><b>${iso(plan.weekCost)}</b>${esc(L.stats.cost)}</div>
</div>
<h2>${esc(L.weekAtGlance)}</h2>
<table><thead><tr><th></th><th>${esc(L.lunch)}</th><th>${esc(L.dinner)}</th></tr></thead><tbody>
${plan.days.map(d => `<tr><td>${esc(d.day)}</td><td>${esc(d.lunch?.name || '—')}</td><td>${esc(d.dinner?.name || '—')}</td></tr>`).join('\n')}
</tbody></table>
<h2 class="daybreak">${esc(L.dayByDay)}</h2>
${plan.days.map(d => `<div class="day"><h3>${esc(d.day)}</h3>${card(L.lunch, d.lunch) || card(L.dinner, d.dinner)}</div>${d.lunch ? card(L.dinner, d.dinner) : ''}`).join('\n')}
<h2 class="daybreak">${esc(L.sectionShop)}</h2>
<p class="tip"><b>${esc(L.tipLabel)}:</b> ${esc(L.tipText)}</p>
${(plan.shoppingGroups || []).map(g => `<div class="group"><h3>${esc(g.label)}</h3><ul class="items">${g.items.map(i => `<li><span>${esc(i.name)}</span>${i.qty ? `<span class="qty">${iso(i.qty)}</span>` : ''}</li>`).join('')}</ul></div>`).join('\n')}
${probe ? PROBE : ''}
</body></html>`;
}
