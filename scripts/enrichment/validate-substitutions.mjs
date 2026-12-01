#!/usr/bin/env node
// PS-003 (owner approval 2026-12-01, SB-07): validator for
// data/enrichment/substitutions.json. Every entry needs from, to, ratio, use,
// a cited public source {title, url, publisher}, a validation state and an
// explicit allergenNote (string or null). Nothing here is shown to users
// until a specialist validates it (allergy safety, SF-004).
// Usage: node scripts/enrichment/validate-substitutions.mjs [file]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const STATES = ['source-cited', 'specialist-validated'];
const TEXT = ['id', 'from', 'to', 'ratio', 'use'];
const nonEmpty = v => typeof v === 'string' && v.trim().length > 0;

export function validateSubstitutions(data) {
  const errors = [];
  if (!data || typeof data !== 'object' || !Array.isArray(data.entries)) return ['root: expected { entries: [...] }'];
  if (!data.entries.length) errors.push('entries: empty');
  const ids = new Set(), pairs = new Set();
  data.entries.forEach((e, i) => {
    const at = `entries[${i}]${e && nonEmpty(e.id) ? ` (${e.id})` : ''}`;
    if (!e || typeof e !== 'object') { errors.push(`${at}: not an object`); return; }
    for (const k of TEXT) if (!nonEmpty(e[k])) errors.push(`${at}: missing ${k}`);
    if (!STATES.includes(e.state)) errors.push(`${at}: unknown state ${JSON.stringify(e.state)}`);
    if (!('allergenNote' in e) || !(e.allergenNote === null || nonEmpty(e.allergenNote))) errors.push(`${at}: allergenNote must be a non-empty string or null`);
    const s = e.source;
    if (!s || typeof s !== 'object') errors.push(`${at}: missing source`);
    else {
      for (const k of ['title', 'url', 'publisher']) if (!nonEmpty(s[k])) errors.push(`${at}: missing source.${k}`);
      if (nonEmpty(s.url) && !/^https:\/\/[^\s/]+\.[^\s/]+\//.test(s.url)) errors.push(`${at}: source.url must be an https URL`);
    }
    if (nonEmpty(e.id)) { if (ids.has(e.id)) errors.push(`${at}: duplicate id`); ids.add(e.id); }
    if (nonEmpty(e.from) && nonEmpty(e.to)) {
      const key = `${e.from.trim().toLowerCase()} → ${e.to.trim().toLowerCase()}`;
      if (pairs.has(key)) errors.push(`${at}: duplicate pair ${key}`);
      pairs.add(key);
    }
  });
  return errors;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  const file = process.argv[2] ? path.resolve(process.argv[2]) : path.join(root, 'data', 'enrichment', 'substitutions.json');
  let data;
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (err) { console.error(`FAIL cannot read ${file}: ${err.message}`); process.exit(1); }
  const errors = validateSubstitutions(data);
  if (errors.length) { for (const e of errors) console.error(`FAIL ${e}`); process.exit(1); }
  const cited = data.entries.filter(e => e.state === 'source-cited').length;
  console.log(`OK ${data.entries.length} substitutions (${cited} source-cited, ${data.entries.length - cited} specialist-validated)`);
}
