// Per diem calculation — pure functions, no DOM.
// Mirrors the logic of PerDiemCalculation.xlsx:
//   reduced rate = daily rate × (1 − reduction)
//   component    = reduced rate × component share × days
//   EUR          = component × EUR rate (EUR per 1 unit of the rate currency)
// Two sets of rules:
//   'ucy'    UCY policy 228/2026 (D1): overnight 60% as a lump sum without receipts, lunch 20% and
//            dinner 20%; meals provided are deducted. Departure and return days pay half the meal
//            allowance, which over a trip comes to one full meal day per night.
//   'capped' The hotel is reimbursed at its actual cost up to the hotel share (hotelReimbursement);
//            for approved exceptions (policy D2) and programme contracts that require it (policy E).

export const DEFAULT_SPLITS = {
  withBreakfast: { hotel: 0.6, lunch: 0.2, dinner: 0.2 },
  withoutBreakfast: { hotel: 0.5, breakfast: 0.1, lunch: 0.2, dinner: 0.2 },
};

/** Policy 228/2026, D1: fixed shares, whatever the booking includes. */
export const UCY_SPLIT = { hotel: 0.6, lunch: 0.2, dinner: 0.2 };

export const RULES = {
  ucy: { key: 'ucy', label: 'UCY policy 228/2026', short: 'Lump sum (UCY policy)',
    help: 'Overnight allowance of 60% paid as a lump sum, no hotel receipt needed; lunch and dinner 20% each, less any meals provided.' },
  capped: { key: 'capped', label: 'Actual hotel cost, up to the allowance', short: 'Actual hotel cost',
    help: 'The hotel is paid at its actual cost, up to the hotel share of the per diem. For approved exceptions and programmes whose contract requires it.' },
};

export const COMPONENT_LABELS = {
  hotel: 'Hotel',
  overnight: 'Overnight (lump sum)',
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
 *   provided         object  — meals provided by the organisers, e.g. { lunch: 1, dinner: 2 } ('ucy' only)
 * @param {object} splits — share of the rate per component (defaults to the Excel's split)
 * @param {'ucy'|'capped'} rules
 */
export function calcSegment(seg, splits = DEFAULT_SPLITS, rules = 'capped') {
  const ucy = rules === 'ucy';
  const dailyRate = Number(seg.dailyRate) || 0;
  const reductionPct = clamp(Number(seg.reductionPct) || 0, 0, 100);
  const nights = Math.max(0, Number(seg.nights) || 0);
  const eurRate = Number(seg.eurRate) > 0 ? Number(seg.eurRate) : null;
  const reduced = dailyRate * (1 - reductionPct / 100);
  const split = ucy ? UCY_SPLIT : seg.breakfastIncluded ? splits.withBreakfast : splits.withoutBreakfast;
  const days = seg.days || {};
  const exclude = seg.exclude || {};
  const provided = ucy ? (seg.provided || {}) : {};

  const components = Object.entries(split).map(([key, share]) => {
    const base = Math.max(0, nights - (Math.max(0, Number(provided[key]) || 0)));
    const d = days[key] === undefined || days[key] === null || days[key] === ''
      ? base
      : Math.max(0, Number(days[key]) || 0);
    const perDay = reduced * share;
    const total = perDay * d;
    return {
      key,
      label: (ucy && key === 'hotel' ? COMPONENT_LABELS.overnight : COMPONENT_LABELS[key]) || key,
      share,
      perDay: round2(perDay),
      days: d,
      total: round2(total),
      totalEur: eurRate ? round2(total * eurRate) : null,
      included: !exclude[key],
    };
  });

  const sum = (list, field) => round2(list.reduce((s, c) => s + (c[field] || 0), 0));
  const hotel = components.filter((c) => c.key === 'hotel');
  const meals = components.filter((c) => c.key !== 'hotel');
  const mealsClaimed = meals.filter((c) => c.included);
  // 'capped': the hotel share is a ceiling, see hotelReimbursement(). 'ucy': a lump sum that can be left out.
  if (!ucy) hotel.forEach((c) => { c.included = true; c.cap = true; });
  const overnight = ucy ? hotel.filter((c) => c.included) : [];

  return {
    reducedRate: round2(reduced),
    components,
    total: sum(components, 'total'),                 // full daily allowance × days
    totalEur: eurRate ? sum(components, 'totalEur') : null,
    hotelAllowance: sum(hotel, 'total'),             // most that can be paid for the hotel
    hotelAllowanceEur: eurRate ? sum(hotel, 'totalEur') : null,
    mealsClaimed: sum(mealsClaimed, 'total'),        // meal shares paid as per diem
    mealsClaimedEur: eurRate ? sum(mealsClaimed, 'totalEur') : null,
    overnight: sum(overnight, 'total'),              // 'ucy': lump-sum overnight allowance claimed
    overnightEur: eurRate ? sum(overnight, 'totalEur') : null,
    claimed: sum([...mealsClaimed, ...overnight], 'total'),
    claimedEur: eurRate ? sum([...mealsClaimed, ...overnight], 'totalEur') : null,
  };
}

/** Sum several calculated segments (EUR only; their local currencies may differ). */
export function sumSegments(results) {
  const pick = (f) => {
    if (!results.length || results.some((r) => r[f] === null)) return null;
    return round2(results.reduce((s, r) => s + r[f], 0));
  };
  return { mealsEur: pick('mealsClaimedEur'), hotelAllowanceEur: pick('hotelAllowanceEur'), totalEur: pick('totalEur'),
    overnightEur: pick('overnightEur') };
}

/**
 * The hotel is reimbursed at its actual cost, but never more than the hotel allowance
 * (the hotel share of the daily rate × nights).
 * @param {number|null} allowanceEur
 * @param {number|null} actualEur  0 when there was no hotel cost; null when not entered yet
 * @returns {{eur: number|null, basis: 'actual'|'cap'|'none'|'missing-cost'|'missing-allowance'}}
 */
export function hotelReimbursement(allowanceEur, actualEur) {
  if (actualEur === 0) return { eur: 0, basis: 'none' };
  if (actualEur === null || actualEur === undefined || Number.isNaN(actualEur)) return { eur: null, basis: 'missing-cost' };
  if (allowanceEur === null || allowanceEur === undefined) return { eur: null, basis: 'missing-allowance' };
  return actualEur <= allowanceEur ? { eur: round2(actualEur), basis: 'actual' } : { eur: round2(allowanceEur), basis: 'cap' };
}

// ---- Getting to and from the airport in Cyprus (policy 228/2026, G)
export const CAR_LUMP_SUM = 30;     // €15 each way, no receipt
export const PARKING_CAP = 50;      // parking receipt reimbursed up to €50

/** Parking receipt reimbursed: actual amount, at most €50. */
export function parkingReimbursement(eur) {
  if (eur === null || eur === undefined) return null;
  return round2(Math.min(PARKING_CAP, Math.max(0, eur)));
}

function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, n)); }

/** Format a number with 2 decimals and thousands separators. */
export function money(n, currency) {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  const s = Number(n).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return currency ? `${s} ${currency}` : s;
}
