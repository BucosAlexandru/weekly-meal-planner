#!/usr/bin/env node
// Acceptance helper for documentation tasks:
//   node scripts/factory/check-doc.mjs <file.md> "Heading one" "Heading two" …
// Passes when the file exists, has ≥ 30 non-empty lines and contains every
// given heading (any level). Keeps "write a spec" tasks verifiable.
import fs from 'node:fs';
const [file, ...headings] = process.argv.slice(2);
if (!file) { console.error('usage: check-doc.mjs <file.md> [heading…]'); process.exit(2); }
if (!fs.existsSync(file)) { console.error(`missing ${file}`); process.exit(1); }
const text = fs.readFileSync(file, 'utf8');
const lines = text.split('\n').filter(l => l.trim()).length;
const missing = headings.filter(h => !new RegExp(`^#{1,6}\\s+.*${h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'mi').test(text));
if (lines < 30) console.error(`${file}: only ${lines} non-empty lines (< 30)`);
if (missing.length) console.error(`${file}: missing headings: ${missing.join(', ')}`);
if (lines < 30 || missing.length) process.exit(1);
console.log(`OK ${file} (${lines} lines, ${headings.length} headings)`);
