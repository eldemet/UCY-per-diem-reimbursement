// Run with: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcSegment, nightsBetween, sumSegments } from '../js/perdiem.js';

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
  assert.equal(r.claimed, 248.4);   // lunch + dinner, hotel excluded
  assert.equal(r.hotel, 558.9);
});

test('missing FX rate leaves EUR totals empty', () => {
  const r = calcSegment({ dailyRate: 100, nights: 1, breakfastIncluded: true });
  assert.equal(r.totalEur, null);
  assert.equal(sumSegments([r]).claimedEur, null);
});

test('nights between dates', () => {
  assert.equal(nightsBetween('2026-03-10', '2026-03-13'), 3);
  assert.equal(nightsBetween('2026-03-29', '2026-03-30'), 1); // DST change
  assert.equal(nightsBetween('', '2026-03-30'), 0);
});
