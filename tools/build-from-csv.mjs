// Build a bundled rate schedule from the official data.gov.cy CSV.
//   node tools/build-from-csv.mjs data/official/subsistence-2026-27.csv tools/meta-2026-27.json data/rates-2026-27.json
// Uses the same cleaning as the in-app import (js/official.js) and prints every correction applied.
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { parseCsv } from '../js/rates.js';
import { officialSchedules } from '../js/official.js';

const [csvPath, metaPath, outPath] = process.argv.slice(2);
if (!csvPath || !metaPath || !outPath) {
  console.error('usage: node tools/build-from-csv.mjs <official.csv> <meta.json> <out.json>');
  process.exit(1);
}
const bytes = await readFile(csvPath);
const text = bytes.toString('utf8').replace(/^﻿/, '');
const meta = JSON.parse(await readFile(metaPath, 'utf8'));
let known = [];
try { known = JSON.parse(await readFile(outPath, 'utf8')).countries.map((c) => c.country); } catch { /* first build */ }

const { schedules, fixes, skipped } = officialSchedules(parseCsv(text), { known });
const s = schedules.find((x) => x.validFrom === meta.validFrom) || schedules[0];
if (!s) throw new Error('No complete year of rates in the file.');
const out = {
  id: meta.id,
  title: meta.title,
  source: meta.source,
  url: meta.url,
  data: { file: csvPath.replace(/^.*\/data\//, 'data/'), sha256: createHash('sha256').update(bytes).digest('hex'), dataset: meta.dataset },
  validFrom: s.validFrom,
  validTo: s.validTo,
  corrections: fixes,
  countries: s.countries,
};
await writeFile(outPath, JSON.stringify(out, null, 1) + '\n');
const locs = s.countries.reduce((n, c) => n + c.locations.length, 0);
console.log(`${outPath}: ${s.countries.length} countries, ${locs} locations, valid ${s.validFrom} to ${s.validTo}`);
if (skipped.length) console.log(`skipped: ${skipped.join(', ')}`);
fixes.forEach((f) => console.log(`fix: ${f}`));
