// Per diem calculation — pure functions, no DOM.
// Mirrors the logic of PerDiemCalculation.xlsx:
//   reduced rate = daily rate × (1 − reduction)
//   component    = reduced rate × component share × days
//   EUR          = component × EUR rate (EUR per 1 unit of the rate currency)

export const DEFAULT_SPLITS = {
  withBreakfast: { hotel: 0.6, lunch: 0.2, dinner: 0.2 },
  withoutBreakfast: { hotel: 0.5, breakfast: 0.1, lunch: 0.2, dinner: 0.2 },
};

export const COMPONENT_LABELS = {
  hotel: 'Hotel',
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
};

const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Whole nights between two ISO dates (YYYY-MM-DD). Returns 0 for missing/invalid input. */
export function nightsBetween(fromIso, toIso) {
  if (!fromIso || !toIso) return 0;
  const a = Date.parse(fromIso + 'T00:00:00Z');
  const b = Date.parse(toIso + 'T00:00:00Z');
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.max(0, Math.round((b - a) / 86400000));
}

/**
 * Calculate one stay segment.
 * @param {object} seg
 *   dailyRate        number  — full daily subsistence rate in the rate currency
 *   reductionPct     number  — 0–100, applied to the whole rate (Excel cell B2)
 *   nights           number  — default number of days for every component
 *   breakfastIncluded boolean — booking includes breakfast (uses withBreakfast split)
 *   days             object  — optional per-component day counts, e.g. { lunch: 2 }
 *   exclude          object  — components left out of the claim, e.g. { hotel: true }
 *   eurRate          number  — EUR per 1 unit of the rate currency (1 for EUR)
 * @param {object} splits — share of the rate per component (defaults to the Excel's split)
 */
export function calcSegment(seg, splits = DEFAULT_SPLITS) {
  const dailyRate = Number(seg.dailyRate) || 0;
  const reductionPct = clamp(Number(seg.reductionPct) || 0, 0, 100);
  const nights = Math.max(0, Number(seg.nights) || 0);
  const eurRate = Number(seg.eurRate) > 0 ? Number(seg.eurRate) : null;
  const reduced = dailyRate * (1 - reductionPct / 100);
  const split = seg.breakfastIncluded ? splits.withBreakfast : splits.withoutBreakfast;
  const days = seg.days || {};
  const exclude = seg.exclude || {};

  const components = Object.entries(split).map(([key, share]) => {
    const d = days[key] === undefined || days[key] === null || days[key] === ''
      ? nights
      : Math.max(0, Number(days[key]) || 0);
    const perDay = reduced * share;
    const total = perDay * d;
    return {
      key,
      label: COMPONENT_LABELS[key] || key,
      share,
      perDay: round2(perDay),
      days: d,
      total: round2(total),
      totalEur: eurRate ? round2(total * eurRate) : null,
      included: !exclude[key],
    };
  });

  const sum = (list, field) => round2(list.reduce((s, c) => s + (c[field] || 0), 0));
  const included = components.filter((c) => c.included);
  const meals = components.filter((c) => c.key !== 'hotel');
  const hotel = components.filter((c) => c.key === 'hotel');

  return {
    reducedRate: round2(reduced),
    components,
    total: sum(components, 'total'),
    totalEur: eurRate ? sum(components, 'totalEur') : null,
    claimed: sum(included, 'total'),
    claimedEur: eurRate ? sum(included, 'totalEur') : null,
    meals: sum(meals, 'total'),
    mealsEur: eurRate ? sum(meals, 'totalEur') : null,
    hotel: sum(hotel, 'total'),
    hotelEur: eurRate ? sum(hotel, 'totalEur') : null,
  };
}

/** Sum several calculated segments (EUR totals only; local totals may differ in currency). */
export function sumSegments(results) {
  const pick = (f) => {
    if (results.some((r) => r[f] === null)) return null;
    return round2(results.reduce((s, r) => s + r[f], 0));
  };
  return {
    claimedEur: pick('claimedEur'),
    totalEur: pick('totalEur'),
    mealsEur: pick('mealsEur'),
    hotelEur: pick('hotelEur'),
  };
}

function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, n)); }

/** Format a number with 2 decimals and thousands separators. */
export function money(n, currency) {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  const s = Number(n).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return currency ? `${s} ${currency}` : s;
}
