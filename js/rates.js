// Rate schedules: the bundled Cyprus MoF circular plus any schedules imported by the user.
import { getSchedules, putSchedule } from './db.js';

const BUNDLED = ['data/rates-2025-26.json'];
let cache = null;

export async function loadSchedules(force = false) {
  if (cache && !force) return cache;
  const bundled = [];
  for (const url of BUNDLED) {
    try {
      const res = await fetch(url);
      if (res.ok) bundled.push({ ...(await res.json()), bundled: true });
    } catch { /* offline and not cached yet */ }
  }
  const user = await getSchedules();
  cache = [...user, ...bundled].sort((a, b) => (b.validFrom || '').localeCompare(a.validFrom || ''));
  return cache;
}

/** Pick the schedule valid on a date; falls back to the newest one and flags it. */
export function scheduleFor(schedules, isoDate) {
  if (!schedules.length) return { schedule: null, outOfRange: true };
  if (isoDate) {
    const hit = schedules.find((s) => s.validFrom <= isoDate && isoDate <= s.validTo);
    if (hit) return { schedule: hit, outOfRange: false };
  }
  return { schedule: schedules[0], outOfRange: Boolean(isoDate) };
}

export function findCountry(schedule, country) {
  return schedule?.countries.find((c) => c.country === country) || null;
}

export function findRate(schedule, country, location) {
  const c = findCountry(schedule, country);
  if (!c) return null;
  const loc = c.locations.find((l) => l.name === location) || (c.locations.length === 1 ? c.locations[0] : null);
  if (!loc) return null;
  return { amount: loc.amount, currency: c.currency, iso: c.iso, location: loc.name };
}

// ---- CSV import / export -------------------------------------------------
const CSV_HEADER = ['Country', 'Location', 'Currency', 'ISO', 'Amount'];

export function scheduleToCsv(schedule) {
  const esc = (v) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = [CSV_HEADER.join(',')];
  for (const c of schedule.countries) {
    for (const l of c.locations) rows.push([c.country, l.name, c.currency, c.iso, l.amount].map(esc).join(','));
  }
  return rows.join('\n');
}

export function parseCsv(text) {
  const rows = [];
  let row = [], field = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') q = false;
      else field += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += ch;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

export async function importScheduleCsv(text, meta) {
  const rows = parseCsv(text.replace(/^﻿/, ''));
  const head = rows.shift()?.map((h) => h.trim().toLowerCase());
  const col = (name) => head.indexOf(name);
  const ic = col('country'), il = col('location'), icur = col('currency'), iiso = col('iso'), ia = col('amount');
  if (ic < 0 || il < 0 || ia < 0) throw new Error('The CSV needs the columns Country, Location, Currency, ISO, Amount.');
  const map = new Map();
  rows.forEach((r, n) => {
    const amount = Number(String(r[ia]).replace(/[,\s]/g, ''));
    if (!r[ic] || !Number.isFinite(amount)) throw new Error(`Row ${n + 2}: country or amount is missing.`);
    const key = r[ic].trim();
    if (!map.has(key)) map.set(key, { country: key, currency: (r[icur] || '').trim(), iso: (r[iiso] || '').trim().toUpperCase(), locations: [] });
    map.get(key).locations.push({ name: (r[il] || 'All areas').trim(), amount });
  });
  const schedule = {
    id: 'user-' + Date.now(),
    title: meta.title || 'Imported rate schedule',
    source: meta.source || 'Imported CSV',
    validFrom: meta.validFrom,
    validTo: meta.validTo,
    countries: [...map.values()],
    importedAt: new Date().toISOString(),
  };
  await putSchedule(schedule);
  cache = null;
  return schedule;
}

export function invalidateSchedules() { cache = null; }
