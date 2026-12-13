import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { officialSchedules, officialCountry, officialLocation, officialCurrency, clean, isoDate, amountOf, seasonalAmount } from '../js/official.js';
import { parseCsv } from '../js/rates.js';

test('cells are cleaned: Greek look-alikes, apostrophes, spaces', () => {
  assert.equal(clean('Εlsewhere'), 'Elsewhere');
  assert.equal(clean('CFA Franc(ΧΑF)'), 'CFA Franc(XAF)');
  assert.equal(clean('Nuku´Alofa'), "Nuku'Alofa");
  assert.equal(clean('CAYMAN  ISLANDS '), 'CAYMAN ISLANDS');
  assert.equal(clean('Λάρνακα'), 'Λάρνακα');   // real Greek is left alone
});

test('names map to the ones saved trips use', () => {
  assert.equal(officialCountry('ANDORA'), 'Andorra');
  assert.equal(officialCountry('LIBYAN '), 'Libya');
  assert.equal(officialCountry("COTE D'  IVOIRE"), "Cote d'Ivoire");
  assert.equal(officialCountry('BELGIUM', ['Belgium']), 'Belgium');
  assert.equal(officialCountry('NEW LAND OF THE FUTURE'), 'New Land of the Future');
  assert.equal(officialLocation('Kazakhstan', 'Almati'), 'Almaty');
  assert.equal(officialLocation('Turkey', 'Constantinoupoli'), 'Istanbul (Constantinoupoli)');
  assert.equal(officialLocation('Austria', 'All Towns'), 'All areas');
});

test('wrong currency codes are corrected', () => {
  assert.equal(officialCurrency('Tanzania, United Republic of', 'Mwanza', 'KES', 'Shilling').iso, 'TZS');
  assert.equal(officialCurrency('Kenya', 'Nairobi', 'KES', 'Shilling').iso, 'KES');
  assert.deepEqual(officialCurrency('Bulgaria', 'Sofia', 'BGN', 'new Lev', '2026-03-01').iso, 'EUR');
  assert.equal(officialCurrency('Bulgaria', 'Sofia', 'BGN', 'new Lev', '2025-03-01').iso, 'BGN');   // before the euro
});

test('dates and amounts as the CSV writes them', () => {
  assert.equal(isoDate('01/03/2026'), '2026-03-01');
  assert.equal(isoDate('#VALUE!'), '');
  assert.equal(isoDate('30/9/20190'), '');
  assert.equal(amountOf('"387,500"'.replace(/"/g, '')), 387500);
});

test('the bundled 2026–27 table is the official CSV, cleaned', async () => {
  const csv = await readFile(new URL('../data/official/subsistence-2026-27.csv', import.meta.url), 'utf8');
  const bundled = JSON.parse(await readFile(new URL('../data/rates-2026-27.json', import.meta.url), 'utf8'));
  const { schedules, fixes } = officialSchedules(parseCsv(csv.replace(/^﻿/, '')));
  assert.equal(schedules.length, 1);
  const s = schedules[0];
  assert.equal(s.validFrom, '2026-03-01'); assert.equal(s.validTo, '2027-02-28');
  assert.deepEqual(s.countries, bundled.countries);
  const rate = (c, l) => s.countries.find((x) => x.country === c).locations.find((x) => x.name === l);
  assert.equal(rate('Argentina', 'Neuquen').amount, 385700);            // circular, not the CSV's 387,500
  assert.equal(rate('Moldova, Republic of', 'Elsewhere').amount, 2575);
  assert.equal(s.countries.find((x) => x.country === 'Bulgaria').iso, 'EUR');
  assert.ok(fixes.some((f) => f.includes('Neuquen')));
});

test('an all-years file gives one schedule per year, with seasons', () => {
  const rows = parseCsv([
    'COUNTRY,TOWN,DATE_FROM,DATE_TO,AMOUNT,CURRENCY,CURRENCY CODE',
    'MONTENEGRO,"Bar, Becici",01/03/2025,28/02/2026,180,Euro,EUR',
    'MONTENEGRO,"Bar, Becici",15/06/2025,15/09/2025,240,Euro,EUR',
    'MONTENEGRO,"Bar, Becici",01/03/2025,28/02/2026,180,Euro,EUR',
    'MONTENEGRO,"Bar, Becici",01/03/2026,28/02/2027,202,Euro,EUR',
    'BELGIUM,Brussels,01/03/2026,28/02/2027,"1,345",Euro,EUR',
    'BELGIUM,Brussels,#VALUE!,28/02/2027,345,Euro,EUR',
  ].join('\n'));
  const { schedules, skipped } = officialSchedules(rows);
  assert.deepEqual(schedules.map((s) => s.validFrom), ['2026-03-01', '2025-03-01']);
  const loc = schedules[1].countries[0].locations[0];
  assert.equal(loc.amount, 180);
  assert.deepEqual(loc.seasons, [{ from: '2025-06-15', to: '2025-09-15', amount: 240 }]);
  assert.equal(seasonalAmount(loc, '2025-07-01'), 240);
  assert.equal(seasonalAmount(loc, '2025-10-01'), 180);
  assert.equal(schedules[0].countries.find((c) => c.country === 'Belgium').locations[0].amount, 1345);
  assert.equal(skipped.length, 1);
});
