// Run with: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcSegment, nightsBetween, sumSegments, hotelReimbursement } from '../js/perdiem.js';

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
  assert.deepEqual(sumSegments([a, b]), { mealsEur: 276 + 178.5, hotelAllowanceEur: 414 + 178.5, totalEur: 690 + 357 });
});
