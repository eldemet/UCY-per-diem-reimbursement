import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, findDates, findAmount, parseNumber, findRoute, suggestTripFromDocs } from '../js/classify.js';

test('numbers in European and English formats', () => {
  assert.equal(parseNumber('1.234,56'), 1234.56);
  assert.equal(parseNumber('1,234.56'), 1234.56);
  assert.equal(parseNumber('420,00'), 420);
  assert.equal(parseNumber('420'), 420);
  assert.equal(parseNumber('1.250'), 1250);
  assert.equal(parseNumber('34.5'), 34.5);
});

test('dates in common formats', () => {
  assert.deepEqual(findDates('Date: 10/03/2026'), ['2026-03-10']);
  assert.deepEqual(findDates('10 MAR 2026 and 2026-03-13'), ['2026-03-10', '2026-03-13']);
  assert.deepEqual(findDates('FLIGHT A3 612 10MAR26'), ['2026-03-10']);
  assert.deepEqual(findDates('March 13, 2026'), ['2026-03-13']);
  assert.deepEqual(findDates('31/02/2026 is not a date'), []);
});

test('amount next to a total label', () => {
  assert.deepEqual(findAmount('Room 3 nights 360.00\nCity tax 12.00\nTotal EUR 372.00'), { value: 372, currency: 'EUR', strong: true });
  assert.equal(findAmount('Subtotal 30.00 VAT 4.50 Total: £34.50').value, 34.5);
  assert.equal(findAmount('Total: £34.50').currency, 'GBP');
  assert.equal(findAmount('Σύνολο 1.234,56 €').value, 1234.56);
  assert.equal(findAmount('no money here'), null);
});

test('route codes', () => {
  assert.deepEqual(findRoute('LCA - BRU  A3 612'), { from: 'LCA', to: 'BRU' });
  assert.deepEqual(findRoute('THE AND BRU → LCA'), { from: 'BRU', to: 'LCA' });
});

test('boarding pass', () => {
  const r = classify({ name: 'scan001.pdf', text: 'AEGEAN BOARDING PASS\nName DEMETRIS\nLCA - BRU Flight A3 612 Date 10MAR26 Gate B12 Seat 14C' });
  assert.equal(r.category, 'boarding'); assert.equal(r.slot, 'pass');
  assert.equal(r.date, '2026-03-10');
  assert.deepEqual(r.route, { from: 'LCA', to: 'BRU' });
  assert.equal(r.desc, 'Aegean Airlines, LCA → BRU');
});

test('hotel invoice vs booking', () => {
  const inv = classify({ name: 'doc.pdf', text: 'Hotel Amigo Brussels\nINVOICE No 4411\nArrival 10/03/2026 Departure 13/03/2026\n3 nights Room 1204\nCity tax 15.00\nTotal 1.065,00 EUR' });
  assert.equal(inv.category, 'hotel'); assert.equal(inv.slot, 'invoice');
  assert.equal(inv.amount, 1065); assert.equal(inv.currency, 'EUR');
  assert.equal(inv.vendor, 'Hotel Amigo Brussels');
  const book = classify({ name: 'Booking.com confirmation.pdf', text: 'Booking.com\nYour booking is confirmed\nConfirmation number 123\nCheck-in Tue 10 Mar 2026 Check-out Fri 13 Mar 2026\nTotal price € 1,065' });
  assert.equal(book.category, 'hotel'); assert.equal(book.slot, 'booking');
  assert.equal(book.vendor, 'Booking.com');
});

test('bank receipts go to the bank slot of the matching item', () => {
  const r = classify({ name: 'receipt.pdf', text: 'Bank of Cyprus\nCard ending 4417\nTransaction date 13/03/2026\nMerchant HOTEL AMIGO\nAmount EUR 1,065.00' });
  assert.equal(r.slot, 'bank'); assert.equal(r.category, 'hotel'); assert.equal(r.amount, 1065);
  assert.equal(r.desc, 'Hotel Amigo, Bank of Cyprus');
  const unknown = classify({ name: 'statement.pdf', text: 'Revolut card statement\nCard **** 1234\nTransaction 10/03/2026\nAmount 23.40 EUR' });
  assert.equal(unknown.slot, 'bank'); assert.equal(unknown.category, null);
});

test('taxi direction follows the trip dates', () => {
  const trip = { depart: '2026-03-10', return: '2026-03-13' };
  assert.equal(classify({ name: 'uber.pdf', text: 'Uber\nThanks for riding\nTrip on 10 Mar 2026\nTotal €34.50', trip }).category, 'toDest');
  assert.equal(classify({ name: 'uber2.pdf', text: 'Uber\nTrip on 13 Mar 2026\nTotal €31.00', trip }).category, 'toAirport');
  assert.equal(classify({ name: 'taxi back to airport.jpg', text: '', trip }).category, 'toAirport');
});

test('file names alone, and unknowns', () => {
  assert.equal(classify({ name: 'parking.pdf' }).category, 'parking');
  assert.equal(classify({ name: 'agenda final.pdf' }).category, 'agenda');
  assert.equal(classify({ name: 'IMG_2041.jpg' }).category, null);
});

test('trip dates and route from boarding passes', () => {
  const files = [
    { category: 'boarding', date: '2026-03-10', suggestion: { route: { from: 'LCA', to: 'BRU' } } },
    { category: 'inbox', suggestion: { category: 'boarding', date: '2026-03-13', route: { from: 'BRU', to: 'LCA' } } },
  ];
  assert.deepEqual(suggestTripFromDocs(files), { depart: '2026-03-10', return: '2026-03-13', origin: 'LCA', destCode: 'BRU' });
});

// ---- items added for the UCY forms
test('certificate of attendance, registration, paper', () => {
  const cert = classify({ name: 'scan.pdf', text: 'CERTIFICATE OF ATTENDANCE\nThis is to certify that Demetrios Eliades attended the WDSA/CCWI 2026 Conference, Paphos, 18-21 May 2026' });
  assert.equal(cert.category, 'certificate'); assert.equal(cert.slot, 'cert');
  const reg = classify({ name: 'conftool.pdf', text: 'Registration confirmation\nParticipant: Demetrios Eliades, University of Cyprus\nRegistration fee (early bird) 450.00 EUR\nTotal paid 450.00 EUR' });
  assert.equal(reg.category, 'registration'); assert.equal(reg.slot, 'invoice'); assert.equal(reg.amount, 450);
  const bank = classify({ name: 'statement.pdf', text: 'Bank of Cyprus\nCard ending 4417\nMerchant CONFTOOL*WDSA REGISTRATION\nAmount EUR 450.00' });
  assert.equal(bank.slot, 'bank'); assert.equal(bank.category, 'registration');
  const paper = classify({ name: 'paper.pdf', text: 'Abstract. Leak localisation...\nKeywords: water networks\nAcknowledgments\nThis work was funded by the European Union Horizon Europe grant agreement No 101000000.\nReferences' });
  assert.equal(paper.category, 'acknowledgment'); assert.equal(paper.slot, 'doc');
});

test('a programme or invitation goes to the programme item', () => {
  assert.equal(classify({ name: 'mail.pdf', text: 'Dear Dr Eliades, we are pleased to inform you that your paper has been accepted for presentation' }).category, 'agenda');
  assert.equal(classify({ name: 'Letter of invitation.pdf', text: '' }).category, 'agenda');
});

test('taxis in Cyprus are kept apart from transport abroad', () => {
  const trip = { depart: '2026-03-10', return: '2026-03-13' };
  const cy = classify({ name: 'taxi.jpg', text: 'TAXI RECEIPT\nLarnaca Airport to Nicosia\n10/03/2026\nTotal €45.00', trip });
  assert.equal(cy.category, 'cyTransport'); assert.equal(cy.slot, 'receipt');
  assert.equal(classify({ name: 'uber.pdf', text: 'Uber\nTrip on 10 Mar 2026\nZaventem to Brussels\nTotal €34.50', trip }).category, 'toDest');
});

test('air ticket: agency invoice or e-ticket', () => {
  const inv = classify({ name: 'doc1.pdf', text: 'TRAVEL AGENCY LTD\nINVOICE No 2026/114\nCustomer: University of Cyprus\nAir ticket LCA-BRU-LCA, Aegean Airlines, ticket number 390 1234567890\nVAT 0%\nTotal 412.50 EUR' });
  assert.equal(inv.category, 'tickets'); assert.equal(inv.slot, 'invoice');
  const et = classify({ name: 'doc2.pdf', text: 'Aegean Airlines\nElectronic ticket itinerary receipt\nBooking reference XY12AB\nTicket number 390 1234567890\nBaggage allowance 23kg' });
  assert.equal(et.category, 'tickets'); assert.equal(et.slot, 'eticket');
});

test('trip dates ignore invoice and bank-receipt dates', () => {
  const files = [
    { category: 'tickets', slot: 'invoice', date: '2026-02-20', suggestion: { route: { from: 'LCA', to: 'BRU' } } },
    { category: 'boarding', slot: 'pass', date: '2026-03-10', suggestion: { route: { from: 'LCA', to: 'BRU' } } },
    { category: 'inbox', slot: 'inbox', suggestion: { category: 'boarding', slot: 'pass', date: '2026-03-13', route: { from: 'BRU', to: 'LCA' } } },
    { category: 'tickets', slot: 'bank', date: '2026-02-21' },
  ];
  assert.deepEqual(suggestTripFromDocs(files), { depart: '2026-03-10', return: '2026-03-13', origin: 'LCA', destCode: 'BRU' });
});
