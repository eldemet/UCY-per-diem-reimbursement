// Cleaning layer for the government open-data CSV "Πίνακας Επιδόματος Συντήρησης Εξωτερικού"
// (data.gov.cy, columns COUNTRY, TOWN, DATE_FROM, DATE_TO, AMOUNT, CURRENCY, CURRENCY CODE).
// Pure functions, no DOM: used by the in-app CSV import and by tools/build-from-csv.mjs.
//
// It maps the CSV's spellings to the names the app (and every saved trip) uses, fixes currency
// codes the CSV gets wrong, and applies the few amounts where the CSV disagrees with the signed
// circular. Unknown names fall back to a tidy title case, so a future year imports cleanly.

export const OFFICIAL_DATASET_URL = 'https://www.data.gov.cy/el/dataset/pinakas-epidomatos-syntirisis-exoterikoy';

// CSV country (upper case, spaces collapsed) -> app name
const COUNTRY_ALIASES = {
  'ANDORA': 'Andorra',
  'BOSNIA – HERZEGOVINA': 'Bosnia - Herzegovina',
  "COTE D' IVOIRE": "Cote d'Ivoire",
  'ESWATINI (EX SWAZILAND)': 'Eswatini',
  'LIBYAN': 'Libya',
  'LICHTENSTEIN': 'Liechtenstein',
  'US VIRGIN ISLANDS': 'US Virgin Islands',
};

// "App country|CSV town" -> app location name
const LOCATION_ALIASES = {
  'Antigua and Barbuda|Antigua': 'All areas',
  'Bulgaria|Burgas, Plovdiv, Stara Zagora, Varna': 'Burgas, Plovdiv, Varna',
  'Kazakhstan|Astana/ Nur- Sultan': 'Astana / Nur-Sultan',
  'Kazakhstan|Almati': 'Almaty',
  'Netherlands Antilles|St. Maarten': 'Sint Maarten',
  'Romania|Cluj- Napoca, Sibiu': 'Cluj-Napoca, Sibiu',
  'Turkey|Constantinoupoli': 'Istanbul (Constantinoupoli)',
  'Turkey|Smyrne': 'Izmir (Smyrne)',
  'Ukraine|Odessa': 'Odesa',
};

const ALL_AREAS = new Set(['all towns', 'all areas', 'all']);

// Currency codes the CSV gets wrong. `from` limits a fix to schedules starting on or after a date.
const ISO_FIXES = [
  { country: 'Tanzania, United Republic of', bad: 'KES', iso: 'TZS', why: 'Tanzanian shilling, not Kenyan' },
  { country: 'Sierra Leone', bad: 'SLL', iso: 'SLE', why: 'the redenominated leone, as the amounts are' },
  { country: 'France, New Caledonia', bad: 'CFPF', iso: 'XPF', why: 'CFP franc' },
  { country: 'Aruba', bad: 'ANG', iso: 'AWG', why: 'Aruban florin' },
  { country: 'Bulgaria', bad: 'BGN', iso: 'EUR', currency: 'Euro', from: '2026-01-01', why: 'Bulgaria uses the euro; the circular gives these rates in euro' },
  { country: 'Netherlands Antilles', location: 'Sint Maarten', bad: 'ANG', iso: 'XCG', currency: 'Caribbean Guilder', why: 'as in the circular' },
];

// Amounts where the CSV disagrees with the signed circular (checked against the scanned PDF).
const AMOUNT_ERRATA = [
  { validFrom: '2026-03-01', country: 'Argentina', location: 'Neuquen', csv: 387500, amount: 385700,
    note: 'Circular No. 1786 prints ARS 385,700; the open-data CSV has 387,500.' },
];

// Greek capitals that look like Latin ones ("Εlsewhere", "CFA Franc(ΧΑF)") -> Latin
const LOOKALIKE = { 'Α': 'A', 'Β': 'B', 'Ε': 'E', 'Ζ': 'Z', 'Η': 'H', 'Ι': 'I', 'Κ': 'K', 'Μ': 'M', 'Ν': 'N', 'Ο': 'O', 'Ρ': 'P', 'Τ': 'T', 'Υ': 'Y', 'Χ': 'X' };

/** Clean a CSV cell: Latin look-alikes, typographic apostrophes, repeated spaces. */
export function clean(s) {
  let out = String(s ?? '').replace(/[´’]/g, "'").replace(/\s+/g, ' ').trim();
  // only swap look-alikes inside otherwise Latin text, never in real Greek words
  if (/[A-Za-z]/.test(out)) out = out.replace(/[ΑΒΕΖΗΙΚΜΝΟΡΤΥΧ]/g, (c) => LOOKALIKE[c]);
  return out;
}

function titleCase(s) {
  return s.toLowerCase().replace(/(^|[^a-z'])([a-z])/g, (m, p, c) => p + c.toUpperCase())
    .replace(/\b(Of|And|The)\b/g, (w) => w.toLowerCase()).replace(/^./, (c) => c.toUpperCase());
}

/** CSV country -> app country name; `known` are the names already in use (bundled schedules). */
export function officialCountry(raw, known = []) {
  const s = clean(raw);
  const alias = COUNTRY_ALIASES[s.toUpperCase()];
  if (alias) return alias;
  const hit = known.find((k) => k.toLowerCase() === s.toLowerCase());
  if (hit) return hit;
  return s === s.toUpperCase() ? titleCase(s) : s;
}

/** CSV town -> app location name (needs the app country). */
export function officialLocation(country, raw) {
  const s = clean(raw);
  if (!s || ALL_AREAS.has(s.toLowerCase())) return 'All areas';
  return LOCATION_ALIASES[`${country}|${s}`] || s;
}

/** Corrected { iso, currency } for a row, plus what was changed. */
export function officialCurrency(country, location, iso, currency, validFrom = '') {
  const code = clean(iso).toUpperCase();
  const fix = ISO_FIXES.find((f) => f.country === country && f.bad === code
    && (!f.location || f.location === location) && (!f.from || validFrom >= f.from));
  if (!fix) return { iso: code, currency: clean(currency), fixed: null };
  return { iso: fix.iso, currency: fix.currency || clean(currency), fixed: `${code} → ${fix.iso} (${fix.why})` };
}

/** Circular value where the CSV is known to be wrong. */
export function officialAmount(country, location, amount, validFrom = '') {
  const e = AMOUNT_ERRATA.find((x) => x.validFrom === validFrom && x.country === country && x.location === location && x.csv === amount);
  return e ? { amount: e.amount, fixed: e.note } : { amount, fixed: null };
}

/** "01/03/2026" or "2026-03-01" -> "2026-03-01"; '' if not a date (the CSV has some "#VALUE!") */
export function isoDate(s) {
  s = String(s || '').trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (!m) return '';
  const d = +m[1], mo = +m[2], y = +m[3];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return '';
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** "387,500" / "387500" -> 387500 */
export function amountOf(s) {
  const n = Number(String(s ?? '').replace(/[\s,]/g, ''));
  return Number.isFinite(n) && String(s ?? '').trim() !== '' ? n : NaN;
}

/**
 * Turn parsed CSV rows (header row first) into rate schedules, one per validity period.
 * Rows outside the main period of a year (seasonal rates) become `seasons` on the location.
 * @returns {{ schedules: object[], fixes: string[], skipped: string[] }}
 */
export function officialSchedules(rows, { known = [] } = {}) {
  const head = rows[0].map((h) => clean(h).toLowerCase().replace(/[\s-]+/g, '_'));
  const col = (n) => head.indexOf(n);
  const ic = col('country'), it = col('town'), ifrom = col('date_from'), ito = col('date_to'),
    ia = col('amount'), icur = col('currency'), iiso = col('currency_code');
  if ([ic, it, ifrom, ito, ia, iiso].some((i) => i < 0)) throw new Error('Not the data.gov.cy format (COUNTRY, TOWN, DATE_FROM, DATE_TO, AMOUNT, CURRENCY, CURRENCY CODE).');

  const fixes = [], skipped = [];
  const periods = new Map();     // "from|to" -> rows
  rows.slice(1).forEach((r, n) => {
    const from = isoDate(r[ifrom]), to = isoDate(r[ito]), amount = amountOf(r[ia]);
    if (!clean(r[ic]) || !from || !to || !(amount > 0)) { skipped.push(`row ${n + 2}`); return; }
    const k = `${from}|${to}`;
    if (!periods.has(k)) periods.set(k, []);
    periods.get(k).push({ r, from, to, amount });
  });

  // A "year" is a period that covers 12 months; shorter periods are seasons inside one.
  const years = [...periods.keys()].map((k) => k.split('|')).filter(([a, b]) => monthsBetween(a, b) >= 11);
  const schedules = [];
  for (const [yFrom, yTo] of years.sort((a, b) => b[0].localeCompare(a[0]))) {
    const map = new Map(), seen = new Set();
    const add = ({ r, from, to, amount }, season) => {
      const country = officialCountry(r[ic], known);
      const location = officialLocation(country, r[it]);
      const key = `${country}|${location}|${season ? `${from}|${to}` : ''}`;
      if (seen.has(key)) return;            // the all-years file repeats some rows
      seen.add(key);
      const cur = officialCurrency(country, location, r[iiso], icur >= 0 ? r[icur] : '', yFrom);
      if (cur.fixed) fixes.push(`${country}, ${location}: ${cur.fixed}`);
      const amt = officialAmount(country, location, amount, yFrom);
      if (amt.fixed) fixes.push(`${country}, ${location}: ${amt.fixed}`);
      if (!map.has(country)) map.set(country, { country, currency: cur.currency, iso: cur.iso, locations: [] });
      const c = map.get(country);
      let loc = c.locations.find((l) => l.name === location);
      if (!loc) {
        loc = { name: location, amount: amt.amount };
        if (cur.iso !== c.iso) { loc.currency = cur.currency; loc.iso = cur.iso; }
        c.locations.push(loc);
      }
      if (season) (loc.seasons ||= []).push({ from, to, amount: amt.amount });
      else loc.amount = amt.amount;
    };
    for (const row of periods.get(`${yFrom}|${yTo}`)) add(row, false);
    for (const [k, list] of periods) {
      const [a, b] = k.split('|');
      if (a === yFrom && b === yTo) continue;
      if (a >= yFrom && b <= yTo) list.forEach((row) => add(row, true));
    }
    schedules.push({ validFrom: yFrom, validTo: yTo, countries: [...map.values()] });
  }
  return { schedules, fixes: [...new Set(fixes)], skipped };
}

function monthsBetween(a, b) {
  const [y1, m1] = a.split('-').map(Number), [y2, m2] = b.split('-').map(Number);
  return (y2 - y1) * 12 + (m2 - m1);
}

/** Daily amount for a location on a date, honouring seasonal rates. */
export function seasonalAmount(loc, isoDate) {
  const s = isoDate && loc.seasons?.find((x) => x.from <= isoDate && isoDate <= x.to);
  return s ? s.amount : loc.amount;
}
