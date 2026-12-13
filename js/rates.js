// Rate schedules: the bundled Cyprus MoF circulars plus any schedules imported by the user.
import { getSchedules, putSchedule } from './db.js';
import { officialSchedules, seasonalAmount } from './official.js';

const BUNDLED = ['data/rates-2026-27.json', 'data/rates-2025-26.json'];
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
  // Newest period first; for the same period an imported schedule wins over a bundled one.
  cache = [...user, ...bundled].sort((a, b) =>
    (b.validFrom || '').localeCompare(a.validFrom || '') || (a.bundled ? 1 : 0) - (b.bundled ? 1 : 0));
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

export function findLocation(schedule, country, location) {
  const c = findCountry(schedule, country);
  if (!c) return null;
  return c.locations.find((l) => l.name === location) || (c.locations.length === 1 ? c.locations[0] : null);
}

export function findRate(schedule, country, location, date = '') {
  const c = findCountry(schedule, country);
  const loc = findLocation(schedule, country, location);
  if (!c || !loc) return null;
  // A location can carry its own currency (e.g. Sint Maarten in Caribbean guilders) and seasonal rates.
  return { amount: seasonalAmount(loc, date), currency: loc.currency || c.currency, iso: loc.iso || c.iso, location: loc.name,
    seasonal: Boolean(loc.seasons?.length) };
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
    for (const l of c.locations) rows.push([c.country, l.name, l.currency || c.currency, l.iso || c.iso, l.amount].map(esc).join(','));
  }
  return rows.join('\n');
}

export function parseCsv(text) {
  const rows = [];
  let row = [], field = '', q = false;
  const sep = detectSeparator(text);
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') q = false;
      else field += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += ch;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

function detectSeparator(text) {
  const first = text.split(/\r?\n/, 1)[0] || '';
  const count = (ch) => first.split(ch).length - 1;
  return count(';') > count(',') ? ';' : count('\t') > count(',') ? '\t' : ',';
}

/** Title-case an upper-case country name the way the bundled tables spell it. */
export function countryName(raw, known = []) {
  const s = String(raw || '').trim().replace(/\s+/g, ' ');
  const hit = known.find((k) => k.toLowerCase() === s.toLowerCase());
  if (hit) return hit;
  if (s !== s.toUpperCase()) return s;
  return s.toLowerCase().replace(/(^|[^a-z'’])([a-z])/g, (m, p, c) => p + c.toUpperCase())
    .replace(/\b(Of|And|The)\b/g, (w) => w.toLowerCase()).replace(/^./, (c) => c.toUpperCase());
}

const LOCATION_ALIASES = { 'all towns': 'All areas', 'all areas': 'All areas', 'all': 'All areas' };

/**
 * Import a rate table from CSV. Accepts the government open-data file from data.gov.cy
 * (COUNTRY, TOWN, DATE_FROM, DATE_TO, AMOUNT, CURRENCY, CURRENCY CODE), either one year or the
 * all-years file, and this app's own export (Country, Location, Currency, ISO, Amount).
 * The official file goes through the cleaning in official.js; validity dates come from the file.
 * @returns {Promise<{schedules: object[], fixes: string[]}>}
 */
export async function importScheduleCsv(text, meta, knownCountries = []) {
  const rows = parseCsv(text.replace(/^\uFEFF/, ''));
  if (!rows.length) throw new Error('The file is empty.');
  const head = rows[0].map((h) => h.trim().toLowerCase().replace(/[\s-]+/g, '_'));
  if (head.includes('date_from') && head.includes('town') && head.includes('currency_code')) {
    const { schedules, fixes } = officialSchedules(rows, { known: knownCountries });
    if (!schedules.length) throw new Error('No complete year of rates found in the file.');
    const stamp = Date.now();
    const out = schedules.map((s, i) => ({
      id: `user-${stamp}-${i}`,
      title: (schedules.length === 1 && meta.title) || `Subsistence rates ${s.validFrom.slice(0, 4)}–${s.validTo.slice(2, 4)}`,
      source: 'data.gov.cy open data (imported)',
      url: OFFICIAL_URL,
      ...s,
      importedAt: new Date().toISOString(),
      fixes,
    }));
    for (const s of out) await putSchedule(s);
    cache = null;
    return { schedules: out, fixes };
  }
  return { schedules: [await importAppCsv(rows, meta, knownCountries)], fixes: [] };
}

const OFFICIAL_URL = 'https://www.data.gov.cy/el/dataset/pinakas-epidomatos-syntirisis-exoterikoy';

async function importAppCsv(rows, meta, knownCountries) {
  const head = rows.shift()?.map((h) => h.trim().toLowerCase().replace(/[\s-]+/g, '_'));
  const col = (...names) => names.map((n) => head.indexOf(n)).find((i) => i >= 0) ?? -1;
  const ic = col('country'), il = col('location', 'town', 'city'), icur = col('currency'),
    iiso = col('iso', 'currency_code', 'code'), ia = col('amount', 'rate');
  if (ic < 0 || ia < 0) throw new Error('The CSV needs at least the columns Country and Amount (plus Location, Currency and ISO).');

  const map = new Map();
  rows.forEach((r, n) => {
    const amount = Number(String(r[ia] ?? '').replace(/[,\s]/g, ''));
    if (!r[ic]?.trim() || !Number.isFinite(amount) || String(r[ia] ?? '').trim() === '') {
      throw new Error(`Row ${n + 2}: country or amount is missing.`);
    }
    const name = countryName(r[ic], knownCountries);
    const currency = icur >= 0 ? (r[icur] || '').trim() : '';
    const iso = iiso >= 0 ? (r[iiso] || '').trim().toUpperCase() : '';
    if (!map.has(name)) map.set(name, { country: name, currency, iso, locations: [] });
    const c = map.get(name);
    const rawLoc = il >= 0 ? (r[il] || '').trim() : '';
    const loc = { name: LOCATION_ALIASES[rawLoc.toLowerCase()] || rawLoc || 'All areas', amount };
    if (iso && iso !== c.iso) { loc.currency = currency; loc.iso = iso; }
    c.locations.push(loc);
  });
  const { validFrom, validTo } = meta;
  if (!validFrom || !validTo) throw new Error('Enter the validity dates: this CSV does not include them.');
  if (validFrom > validTo) throw new Error('“Valid from” must be before “Valid to”.');
  const schedule = {
    id: 'user-' + Date.now(),
    title: meta.title || `Imported rates ${validFrom.slice(0, 4)}–${validTo.slice(2, 4)}`,
    source: meta.source || 'Imported CSV',
    validFrom,
    validTo,
    countries: [...map.values()],
    importedAt: new Date().toISOString(),
  };
  await putSchedule(schedule);
  cache = null;
  return schedule;
}

export function invalidateSchedules() { cache = null; }
