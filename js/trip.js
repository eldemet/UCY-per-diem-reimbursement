// Trip model and the per-trip computation shared by the screen, the printout and the ZIP export.
import { uid } from './db.js';
import { calcSegment, sumSegments, nightsBetween, DEFAULT_SPLITS, hotelReimbursement } from './perdiem.js';
import { scheduleFor, findRate, findCountry } from './rates.js';
import { CATEGORIES } from './categories.js';

export function newSegment(over = {}) {
  return {
    id: uid(),
    country: '',
    location: '',
    nights: 0,
    breakfastIncluded: true,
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
  const found = findRate(schedule, seg.country, seg.location);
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

export function computeSegments(segments, schedules, date, splits = DEFAULT_SPLITS) {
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
      eurRate: eur,
    }, splits);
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

/**
 * Claim = meal shares of the per diem
 *       + hotel at actual cost, capped at the hotel share of the per diem
 *       + other expenses at cost (parking, tickets, transfers, other).
 */
export function computeTrip(trip, schedules, splits) {
  const perDiem = computeSegments(trip.perDiem?.segments || [], schedules, trip.depart, splits);
  const actual = hotelActual(trip);
  const hotel = { allowanceEur: perDiem.totals.hotelAllowanceEur, actualEur: actual.eur, actualState: actual.state,
    ...hotelReimbursement(perDiem.totals.hotelAllowanceEur, actual.eur) };
  const expenses = CATEGORIES.filter((c) => c.expense && c.key !== 'hotel' && !trip.na?.[c.key]).map((c) => {
    const exp = trip.expenses?.[c.key];
    return { category: c, exp, eur: expenseEur(exp) };
  }).filter((e) => e.exp && e.exp.amount !== '' && e.exp.amount !== undefined && e.exp.amount !== null);
  const expensesEur = expenses.some((e) => e.eur === null) ? null : r2(expenses.reduce((s, e) => s + e.eur, 0));
  const mealsEur = perDiem.totals.mealsEur;
  const parts = [mealsEur, hotel.eur, expensesEur];
  const grand = parts.some((p) => p === null) ? null : r2(parts.reduce((s, p) => s + p, 0));
  return { perDiem, hotel, expenses, expensesEur, mealsEur, grand };
}

/** One-line explanation of the hotel amount. */
export function hotelBasisText(h) {
  return {
    actual: 'actual cost, within the hotel allowance',
    cap: 'capped at the hotel allowance',
    none: 'no hotel cost',
    'missing-cost': 'enter the hotel’s amount paid',
    'missing-allowance': 'choose the destination under Per diem',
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
