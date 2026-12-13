// Trip model and the per-trip computation shared by the screen, the printout and the ZIP export.
import { uid } from './db.js';
import { calcSegment, sumSegments, nightsBetween, DEFAULT_SPLITS, hotelReimbursement, parkingReimbursement, CAR_LUMP_SUM, PARKING_CAP } from './perdiem.js';
import { scheduleFor, findRate, findCountry } from './rates.js';
import { CATEGORIES } from './categories.js';

export function newSegment(over = {}) {
  return {
    id: uid(),
    country: '',
    location: '',
    nights: 0,
    breakfastIncluded: true,
    provided: {},     // meals provided by the organisers: { lunch, dinner } (UCY policy)
    reductionPct: 0,
    days: {},
    exclude: {},
    customRate: null,
    fx: null, // { rate, source, date, manual }
    ...over,
  };
}

export function newTrip(over = {}) {
  const now = new Date().toISOString();
  return {
    id: uid(),
    title: '',
    purpose: '',
    origin: 'LCA',
    destCode: '',
    destCity: '',
    depart: '',
    return: '',
    project: '',
    status: 'draft',
    notes: '',
    rules: 'ucy',          // 'ucy' (policy 228/2026, lump sum) or 'capped' (actual hotel cost, up to the allowance)
    // For the UCY electronic forms
    entity: '',            // Τμήμα / Οντότητα
    department: '',        // Τμήμα (short code)
    article: '',           // Άρθρο (budget article)
    traveller: '',         // only if someone else travels
    eventFrom: '', eventTo: '',
    airport: '',           // '', 'car', 'carParking', 'taxi', 'none' (getting to the airport in Cyprus)
    agencyPays: false,     // ticket paid by the University directly to the travel agency
    advance: false,        // advance payment requested before the trip (forms 2 and 3)
    otherFunding: false, otherFundingDetails: '',
    mealDays: null,        // override for "days of meal allowance" (default: trip days)
    formComments: '',
    perDiem: { segments: [newSegment()] },
    expenses: {},
    na: {},
    createdAt: now,
    updatedAt: now,
    ...over,
  };
}

export const STATUSES = [
  { key: 'draft', label: 'Draft' },
  { key: 'submitted', label: 'Submitted' },
  { key: 'paid', label: 'Reimbursed' },
];

export const tripNights = (trip) => nightsBetween(trip.depart, trip.return);

/** Resolve the daily rate for a segment (from the schedule or the manual override). */
export function segmentRate(seg, schedules, date) {
  const { schedule, outOfRange } = scheduleFor(schedules, date);
  const found = findRate(schedule, seg.country, seg.location, date);
  const c = findCountry(schedule, seg.country);
  let rate = found;
  if (seg.customRate !== null && seg.customRate !== '' && seg.customRate !== undefined && Number(seg.customRate) > 0) {
    rate = { amount: Number(seg.customRate), currency: found?.currency || c?.currency || '', iso: found?.iso || c?.iso || '', location: seg.location, custom: true };
  }
  return { rate, schedule, outOfRange };
}

export function segmentEurRate(seg, rate) {
  if (!rate) return null;
  if (rate.iso === 'EUR') return 1;
  return seg.fx?.rate > 0 ? Number(seg.fx.rate) : null;
}

export function computeSegments(segments, schedules, date, splits = DEFAULT_SPLITS, rules = 'capped') {
  const rows = segments.map((seg) => {
    const { rate, schedule, outOfRange } = segmentRate(seg, schedules, date);
    const eur = segmentEurRate(seg, rate);
    const calc = calcSegment({
      dailyRate: rate?.amount || 0,
      reductionPct: seg.reductionPct,
      nights: seg.nights,
      breakfastIncluded: seg.breakfastIncluded,
      days: seg.days,
      exclude: seg.exclude,
      provided: seg.provided,
      eurRate: eur,
    }, splits, rules);
    return { seg, rate, schedule, outOfRange, eurRate: eur, calc };
  });
  const usable = rows.filter((r) => r.rate);
  return { rows, totals: sumSegments(usable.map((r) => r.calc)) };
}

export function expenseEur(exp) {
  if (!exp || exp.amount === '' || exp.amount === null || exp.amount === undefined) return 0;
  const amount = Number(exp.amount) || 0;
  if (!exp.currency || exp.currency === 'EUR') return amount;
  return exp.eurRate > 0 ? amount * Number(exp.eurRate) : null;
}

/** Actual hotel cost in EUR: 0 if the hotel item is marked not needed, null if not entered yet. */
export function hotelActual(trip) {
  if (trip.na?.hotel) return { eur: 0, state: 'none' };
  const exp = trip.expenses?.hotel;
  if (!exp || exp.amount === '' || exp.amount === null || exp.amount === undefined) return { eur: null, state: 'missing' };
  const e = expenseEur(exp);
  return e === null ? { eur: null, state: 'no-rate', exp } : { eur: Math.round(e * 100) / 100, state: 'entered', exp };
}

const r2 = (n) => Math.round(n * 100) / 100;

export const rulesOf = (trip) => trip?.rules || 'capped';   // trips saved before the UCY policy keep their rule
export const usesCar = (trip) => trip?.airport === 'car' || trip?.airport === 'carParking';

/**
 * Claim, under the trip's rules:
 *   'ucy'    = overnight allowance (lump sum) + meals + other expenses
 *   'capped' = meals + hotel at actual cost, capped at the hotel share + other expenses
 * Other expenses: tickets, transport and fees at cost; parking receipt up to €50 and €30 for the
 * car when the trip says a private car was used; the air ticket is left out when the University
 * pays the agency directly.
 */
export function computeTrip(trip, schedules, splits) {
  const rules = rulesOf(trip);
  const perDiem = computeSegments(trip.perDiem?.segments || [], schedules, trip.depart, splits, rules);
  let hotel;
  if (rules === 'ucy') {
    hotel = { allowanceEur: perDiem.totals.hotelAllowanceEur, actualEur: null, actualState: 'lump-sum',
      eur: perDiem.totals.overnightEur, basis: 'lump-sum' };
  } else {
    const actual = hotelActual(trip);
    hotel = { allowanceEur: perDiem.totals.hotelAllowanceEur, actualEur: actual.eur, actualState: actual.state,
      ...hotelReimbursement(perDiem.totals.hotelAllowanceEur, actual.eur) };
  }
  const expenses = CATEGORIES.filter((c) => c.expense && c.key !== 'hotel' && !trip.na?.[c.key]).map((c) => {
    const exp = trip.expenses?.[c.key];
    let eur = expenseEur(exp), note = '';
    if (c.key === 'tickets' && trip.agencyPays) { note = 'paid by the University to the agency'; eur = 0; }
    if (c.key === 'parking' && trip.airport === 'carParking' && eur !== null && eur > PARKING_CAP) { note = `receipt ${r2(eur)} EUR, paid up to ${PARKING_CAP} EUR`; eur = parkingReimbursement(eur); }
    return { category: c, exp, eur, note };
  }).filter((e) => e.exp && e.exp.amount !== '' && e.exp.amount !== undefined && e.exp.amount !== null);
  if (usesCar(trip)) {
    expenses.unshift({ category: { key: 'car', title: 'Private car to and from the airport' }, exp: { amount: CAR_LUMP_SUM, currency: 'EUR' },
      eur: CAR_LUMP_SUM, note: '€15 each way, no receipt', lump: true });
  }
  const expensesEur = expenses.some((e) => e.eur === null) ? null : r2(expenses.reduce((s, e) => s + e.eur, 0));
  const mealsEur = perDiem.totals.mealsEur;
  const parts = [mealsEur, hotel.eur, expensesEur];
  const grand = parts.some((p) => p === null) ? null : r2(parts.reduce((s, p) => s + p, 0));
  return { rules, perDiem, hotel, expenses, expensesEur, mealsEur, grand };
}

/** Event dates check (guide: claimable from the day before to the day after the event). */
export function eventWindow(trip) {
  if (!trip.eventFrom || !trip.depart || !trip.return) return null;
  const to = trip.eventTo || trip.eventFrom;
  const shift = (iso, d) => { const t = new Date(iso + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + d); return t.toISOString().slice(0, 10); };
  const from = shift(trip.eventFrom, -1), until = shift(to, 1);
  return { from, until, early: trip.depart < from, late: trip.return > until,
    maxNights: nightsBetween(from, until) };
}

/** Days of meal allowance for the form: every calendar day of the trip, unless set by hand. */
export function mealDaysOf(trip) {
  if (trip.mealDays !== null && trip.mealDays !== undefined && trip.mealDays !== '') return Number(trip.mealDays);
  const n = nightsBetween(trip.depart, trip.return);
  return trip.depart && trip.return ? n + 1 : 0;
}

/** Meals provided across all stays (lunches + dinners). */
export function mealsProvidedOf(trip) {
  return (trip.perDiem?.segments || []).reduce((n, s) => n + (Number(s.provided?.lunch) || 0) + (Number(s.provided?.dinner) || 0), 0);
}

/** One-line explanation of the hotel amount. */
export function hotelBasisText(h) {
  return {
    actual: 'actual cost, within the hotel allowance',
    cap: 'capped at the hotel allowance',
    none: 'no hotel cost',
    'missing-cost': 'enter the hotel’s amount paid',
    'missing-allowance': 'choose the destination under Per diem',
    'lump-sum': 'overnight allowance, 60% of the daily rate, no receipt',
  }[h.basis] || '';
}

export function slug(s) {
  return (s || 'trip').normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9Ͱ-Ͽ]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'trip';
}

export function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso + 'T00:00:00');
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function tripLabel(trip) {
  return trip.title || [trip.destCity, trip.perDiem?.segments?.[0]?.country].filter(Boolean).join(', ') || 'Untitled trip';
}
