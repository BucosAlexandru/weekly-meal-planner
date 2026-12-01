// PL-015 (owner 2026-12-01, screenshot): Sunday, alone on the last row of the
// two-column week grid, spans the full width (Friday + Saturday together) and
// shows its lunch and dinner side by side. CSS only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const CSS = fs.readFileSync(new URL('../../public/css/style.css', import.meta.url), 'utf8');
const MIN = fs.readFileSync(new URL('../../public/css/style.min.css', import.meta.url), 'utf8');
const APP = fs.readFileSync(new URL('../../public/js/app.js', import.meta.url), 'utf8');

test('the odd last day card spans both columns on the two-column grid', () => {
  const mq = CSS.slice(CSS.indexOf('@media (min-width: 700px) {\n  .pw-days     { grid-template-columns: 1fr 1fr; }'));
  const block = mq.slice(0, mq.indexOf('\n}\n'));
  assert.match(block, /\.pw-days > \.pw-day-card:last-child:nth-child\(odd\) \{\n\s*grid-column: 1 \/ -1;/);
  assert.match(block, /grid-template-columns: 1fr 1fr;\n\s*grid-template-rows: auto 1fr;/, 'lunch and dinner side by side');
  assert.match(block, /\.pw-day-card:last-child:nth-child\(odd\) > \.pw-day-head \{ grid-column: 1 \/ -1; \}/);
  assert.match(block, /> \.pw-meal \+ \.pw-meal \{\n\s*border-top: 0;\n\s*border-inline-start: 1px dashed/, 'RTL-safe divider');
  assert.ok(MIN.includes('.pw-days>.pw-day-card:last-child:nth-child(odd){grid-column:1 / -1'), 'min.css rebuilt');
});

test('the week still renders 7 day cards in order (Sunday last), markup unchanged', () => {
  assert.match(APP, /\$\{weekdays\.map\(\(day, idx\) => `\n\s*<div class="pw-day-card">/);
});
