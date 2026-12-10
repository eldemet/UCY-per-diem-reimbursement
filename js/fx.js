// Exchange rates: returns EUR per 1 unit of a currency (the Excel's "EUR RATE").
// Sources: ECB reference rates via frankfurter.dev (historic, ~30 currencies),
// then open.er-api.com (latest only, 160+ currencies). Results are cached in localStorage.
// Every rate can be overridden by hand in the app.

const FIXED = {
  EUR: { rate: 1, source: 'Euro' },
  BGN: { rate: 1 / 1.95583, source: 'Fixed euro conversion rate (1 EUR = 1.95583 BGN)' },
};

const CACHE_KEY = 'perdiem-fx-cache-v1';
const readCache = () => { try { return JSON.parse(localStorage.getItem(CACHE_KEY)) || {}; } catch { return {}; } };
const writeCache = (c) => { try { localStorage.setItem(CACHE_KEY, JSON.stringify(c)); } catch { /* storage full or blocked */ } };

const today = () => new Date().toISOString().slice(0, 10);

async function fetchJson(url, ms = 8000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally { clearTimeout(timer); }
}

/**
 * @param {string} iso   ISO 4217 code, e.g. "GBP"
 * @param {string} date  YYYY-MM-DD; future or empty dates use the latest rate
 * @returns {Promise<{rate:number, source:string, date:string}>}
 */
export async function eurRate(iso, date) {
  iso = (iso || '').toUpperCase();
  if (FIXED[iso]) return { ...FIXED[iso], date: date || today() };
  const d = !date || date > today() ? 'latest' : date;
  const key = `${iso}|${d}`;
  const cache = readCache();
  if (cache[key] && (d !== 'latest' || Date.now() - cache[key].t < 6 * 3600e3)) return cache[key].v;

  let v = null;
  try {
    const j = await fetchJson(`https://api.frankfurter.dev/v1/${d}?base=EUR&symbols=${iso}`);
    if (j?.rates?.[iso]) v = { rate: 1 / j.rates[iso], source: 'ECB reference rate (frankfurter.dev)', date: j.date };
  } catch { /* not an ECB currency, or offline */ }
  if (!v) {
    try {
      const j = await fetchJson('https://open.er-api.com/v6/latest/EUR');
      if (j?.rates?.[iso]) {
        const on = j.time_last_update_utc ? new Date(j.time_last_update_utc).toISOString().slice(0, 10) : today();
        v = { rate: 1 / j.rates[iso], source: 'open.er-api.com (latest available)', date: on };
      }
    } catch { /* offline */ }
  }
  if (!v) throw new Error(`No exchange rate found for ${iso}. Enter it by hand.`);
  cache[key] = { v, t: Date.now() };
  writeCache(cache);
  return v;
}

export const COMMON_CURRENCIES = ['EUR', 'GBP', 'USD', 'CHF', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'HUF', 'RON', 'TRY', 'ILS', 'AED', 'JPY', 'CNY', 'CAD', 'AUD'];
