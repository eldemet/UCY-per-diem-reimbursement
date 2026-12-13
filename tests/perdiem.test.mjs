// Run with: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcSegment, nightsBetween, sumSegments, hotelReimbursement, parkingReimbursement, DEFAULT_SPLITS } from '../js/perdiem.js';

// Values reproduced from PerDiemCalculation.xlsx (rate 305, no reduction, GBP→EUR 1.14892)
test('booking with breakfast matches the Excel', () => {
  const r = calcSegment({ dailyRate: 305, reductionPct: 0, nights: 3, breakfastIncluded: true, eurRate: 1.14892 });
  const by = Object.fromEntries(r.components.map((c) => [c.key, c]));
  assert.equal(by.hotel.perDay, 183);
  assert.equal(by.hotel.total, 549);
  assert.equal(by.lunch.total, 183);
  assert.equal(by.dinner.total, 183);
  assert.equal(by.hotel.totalEur, 630.76); // 549 × 1.14892 = 630.757…
  assert.equal(r.total, 915);
  assert.equal(r.reducedRate, 305);
});

test('booking without breakfast matches the Excel', () => {
  const r = calcSegment({ dailyRate: 305, reductionPct: 0, nights: 2, breakfastIncluded: false, eurRate: 1 });
  const by = Object.fromEntries(r.components.map((c) => [c.key, c]));
  assert.equal(by.hotel.total, 305);      // 152.5 × 2
  assert.equal(by.breakfast.total, 61);   // 30.5 × 2
  assert.equal(by.lunch.total, 122);
  assert.equal(by.dinner.total, 122);
  assert.equal(r.total, 610);
});

test('reduction, per-component days and exclusions', () => {
  const r = calcSegment({
    dailyRate: 345, reductionPct: 10, nights: 3, breakfastIncluded: true, eurRate: 1,
    days: { lunch: 1 }, exclude: { hotel: true },
  });
  assert.equal(r.reducedRate, 310.5);
  const by = Object.fromEntries(r.components.map((c) => [c.key, c]));
  assert.equal(by.lunch.days, 1);
  assert.equal(by.lunch.total, 62.1);
  assert.equal(by.dinner.total, 186.3);
  assert.equal(r.mealsClaimed, 248.4);   // lunch (1 day) + dinner (3 days)
  assert.equal(r.hotelAllowance, 558.9); // 60% × 310.5 × 3; the hotel share cannot be excluded, it is a ceiling
});

test('missing FX rate leaves EUR totals empty', () => {
  const r = calcSegment({ dailyRate: 100, nights: 1, breakfastIncluded: true });
  assert.equal(r.totalEur, null);
  assert.equal(sumSegments([r]).mealsEur, null);
});

test('nights between dates', () => {
  assert.equal(nightsBetween('2026-03-10', '2026-03-13'), 3);
  assert.equal(nightsBetween('2026-03-29', '2026-03-30'), 1); // DST change
  assert.equal(nightsBetween('', '2026-03-30'), 0);
});

test('hotel: actual cost, up to the hotel allowance', () => {
  const r = calcSegment({ dailyRate: 305, nights: 3, breakfastIncluded: true, eurRate: 1.14892 });
  assert.equal(r.hotelAllowanceEur, 630.76);
  assert.equal(r.mealsClaimedEur, 420.5);                       // lunch + dinner 210.25 each
  assert.deepEqual(hotelReimbursement(r.hotelAllowanceEur, 420), { eur: 420, basis: 'actual' });
  assert.deepEqual(hotelReimbursement(r.hotelAllowanceEur, 700), { eur: 630.76, basis: 'cap' });
  assert.deepEqual(hotelReimbursement(r.hotelAllowanceEur, 630.76), { eur: 630.76, basis: 'actual' });
  assert.deepEqual(hotelReimbursement(r.hotelAllowanceEur, 0), { eur: 0, basis: 'none' });
  assert.equal(hotelReimbursement(r.hotelAllowanceEur, null).basis, 'missing-cost');
  assert.equal(hotelReimbursement(null, 300).basis, 'missing-allowance');
});

test('two stays add up', () => {
  const a = calcSegment({ dailyRate: 345, nights: 2, breakfastIncluded: true, eurRate: 1 });
  const b = calcSegment({ dailyRate: 357, nights: 1, breakfastIncluded: false, eurRate: 1 });
  assert.deepEqual(sumSegments([a, b]), { mealsEur: 276 + 178.5, hotelAllowanceEur: 414 + 178.5, totalEur: 690 + 357, overnightEur: 0 });
});

// ---- UCY policy 228/2026
test('UCY policy: 60% overnight lump sum, lunch and dinner 20% each, breakfast ignored', () => {
  // Brussels 345 EUR, 3 nights: overnight 3 × 207 = 621; meals 3 × 69 × 2 = 414
  for (const breakfastIncluded of [true, false]) {
    const r = calcSegment({ dailyRate: 345, nights: 3, breakfastIncluded, eurRate: 1 }, DEFAULT_SPLITS, 'ucy');
    assert.deepEqual(r.components.map((c) => [c.key, c.share, c.days, c.total]), [['hotel', 0.6, 3, 621], ['lunch', 0.2, 3, 207], ['dinner', 0.2, 3, 207]]);
    assert.equal(r.overnightEur, 621);
    assert.equal(r.mealsClaimedEur, 414);
    assert.equal(r.claimedEur, 1035);
    assert.equal(r.components[0].cap, undefined);
  }
});

test('UCY policy: meals provided are deducted, 20% each', () => {
  const r = calcSegment({ dailyRate: 345, nights: 3, eurRate: 1, provided: { lunch: 2, dinner: 1 } }, DEFAULT_SPLITS, 'ucy');
  assert.deepEqual(r.components.map((c) => c.days), [3, 1, 2]);
  assert.equal(r.mealsClaimedEur, 69 + 138);
  // more meals provided than nights never goes negative
  assert.equal(calcSegment({ dailyRate: 345, nights: 1, eurRate: 1, provided: { lunch: 3 } }, DEFAULT_SPLITS, 'ucy').components[1].days, 0);
});

test('UCY policy: overnight can be left out (accommodation paid by someone else)', () => {
  const r = calcSegment({ dailyRate: 345, nights: 2, eurRate: 1, exclude: { hotel: true } }, DEFAULT_SPLITS, 'ucy');
  assert.equal(r.overnightEur, 0);
  assert.equal(r.claimedEur, 276);
});

test('parking receipt is reimbursed up to 50 EUR', () => {
  assert.equal(parkingReimbursement(36), 36);
  assert.equal(parkingReimbursement(72.4), 50);
  assert.equal(parkingReimbursement(null), null);
});
