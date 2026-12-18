import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { newTrip, newSegment, computeTrip, mealDaysOf, eventWindow } from '../js/trip.js';
import { formAnswers, attachmentPlan, FORMS, formsFor, formDate, euro, prefillUrl, projectChoice, KIOS_PROJECTS, OTHER_PROJECT } from '../js/ucyform.js';
import { missingSlots } from '../js/categories.js';
import { DEFAULT_SPLITS } from '../js/perdiem.js';

const sched = JSON.parse(await readFile(new URL('../data/rates-2026-27.json', import.meta.url), 'utf8'));
const brussels = (over = {}) => newTrip({
  title: 'Steering meeting', purpose: 'Steering committee', depart: '2026-03-10', return: '2026-03-13', destCity: 'Brussels',
  entity: 'Κέντρο Aριστείας για Έρευνα και Καινοτομία - «ΚΟΙΟΣ»', department: 'ΚΟΙΟΣ', article: '0123', project: 'HERMES-CI',
  perDiem: { segments: [newSegment({ country: 'Belgium', location: 'Brussels', nights: 3 })] }, ...over,
});
const A = (trip, files = []) => Object.fromEntries(formAnswers(trip, files, [sched], DEFAULT_SPLITS).map((x) => [x.key, x]));

test('form dates and amounts', () => {
  assert.equal(formDate('2026-03-05'), '5/3/2026');
  assert.equal(euro(250), '€250');
  assert.equal(euro(68.4), '€68,40');
});

test('UCY trip total: lump sum, meals, car and capped parking', () => {
  const t = brussels({ airport: 'carParking', expenses: { tickets: { amount: 412.5, currency: 'EUR' }, parking: { amount: 64, currency: 'EUR' } } });
  t.perDiem.segments[0].provided = { lunch: 2 };
  const r = computeTrip(t, [sched], DEFAULT_SPLITS);
  assert.equal(r.hotel.eur, 621);          // 3 × 60% × 345
  assert.equal(r.mealsEur, 276);           // 1 lunch + 3 dinners × 69
  assert.deepEqual(r.expenses.map((e) => [e.category.key, e.eur]), [['car', 30], ['tickets', 412.5], ['parking', 50]]);
  assert.equal(r.grand, 621 + 276 + 30 + 412.5 + 50);
});

test('ticket paid by the University to the agency is not reimbursed to the traveller', () => {
  const t = brussels({ agencyPays: true, expenses: { tickets: { amount: 412.5, currency: 'EUR' } } });
  const r = computeTrip(t, [sched], DEFAULT_SPLITS);
  assert.equal(r.expenses.find((e) => e.category.key === 'tickets').eur, 0);
  assert.ok(!A(t)['19'].a.includes('Αεροπορικό'));
  assert.equal(A(t)['15'].a, 'Ναι');
});

test('trips saved before the policy keep the actual-hotel rule', () => {
  const t = brussels({ expenses: { hotel: { amount: 300, currency: 'EUR' } } });
  delete t.rules;
  const r = computeTrip(t, [sched], DEFAULT_SPLITS);
  assert.equal(r.rules, 'capped');
  assert.equal(r.hotel.eur, 300);
});

test('answers for the single form', () => {
  const t = brussels({ airport: 'car' });
  t.perDiem.segments[0].provided = { lunch: 1, dinner: 1 };
  const a = A(t, [{ category: 'registration', slot: 'invoice', name: 'reg.pdf' }]);
  assert.equal(a['5'].a, '10/3/2026');
  assert.equal(a['7'].a, 'Belgium'); assert.equal(a['8'].a, 'Brussels');
  assert.equal(a['11'].a, '3'); assert.equal(a['12'].a, '4'); assert.equal(a['13'].a, '2');
  assert.equal(a['14'].a, 'Διαδρομή προς και από το αεροδρόμιο (Χ2) - χωρίς στάθμευση');
  assert.equal(a['17'].a, 'Δεν εφαρμόζεται');
  assert.match(a['18'].a, /Τέλη εγγραφής/);
  assert.ok(Object.values(a).every((x) => !x.missing));
  assert.ok(A(brussels({ entity: '' }))['1'].missing);
  assert.equal(A(brussels())['14'].missing, true);   // airport question not answered yet
});

test('several stays are listed for question 9', () => {
  const t = brussels();
  t.perDiem.segments.push(newSegment({ country: 'France', location: 'Paris', nights: 2 }));
  const a = A(t);
  assert.equal(a['7'].a, 'Belgium, France');
  assert.match(a['9'].a, /Belgium – Brussels: 3 διανυκτερεύσεις; France – Paris: 2/);
  assert.equal(a['11'].a, '5');
});

test('documents go to the right attachment of each form', () => {
  const files = [
    ['tickets', 'invoice'], ['tickets', 'eticket'], ['tickets', 'bank'], ['boarding', 'pass'], ['parking', 'ticket'], ['cyTransport', 'receipt'],
    ['toDest', 'receipt'], ['toAirport', 'bank'], ['otherCity', 'receipt'], ['agenda', 'agenda'], ['certificate', 'cert'],
    ['registration', 'invoice'], ['acknowledgment', 'doc'], ['other', 'doc'],
  ].map(([category, slot], i) => ({ id: String(i), category, slot, name: `${category}-${slot}.pdf` }));
  const ids = (form) => Object.fromEntries(attachmentPlan(form, files).map((a) => [a.n, a.docs.map((d) => `${d.f.category}:${d.f.slot}`)]));
  assert.deepEqual(ids(FORMS.single), {
    1: ['tickets:invoice', 'tickets:bank'], 2: ['tickets:eticket'], 3: ['boarding:pass'], 4: ['parking:ticket', 'cyTransport:receipt'],
    5: ['toDest:receipt', 'toAirport:bank', 'otherCity:receipt'], 6: ['agenda:agenda'], 7: ['certificate:cert'],
    8: ['registration:invoice', 'acknowledgment:doc', 'other:doc'],
  });
  assert.deepEqual(ids(FORMS.before), { 1: ['tickets:invoice', 'tickets:bank'], 2: ['tickets:eticket'], 6: ['agenda:agenda'], 8: ['registration:invoice'] });
  assert.deepEqual(ids(FORMS.after), { 4: ['parking:ticket', 'cyTransport:receipt'], 5: ['toDest:receipt', 'toAirport:bank', 'otherCity:receipt'],
    6: ['boarding:pass'], 7: ['certificate:cert'], 8: ['acknowledgment:doc', 'other:doc'] });
  assert.deepEqual(formsFor(brussels({ advance: true })).map((f) => f.key), ['before', 'after']);
});

test('hotel documents are not required under the UCY lump sum', () => {
  const ucy = missingSlots(brussels(), []).map((m) => m.category.key);
  assert.ok(!ucy.includes('hotel'));
  const capped = missingSlots(brussels({ rules: 'capped' }), []).map((m) => m.category.key);
  assert.ok(capped.includes('hotel'));
  assert.ok(!ucy.includes('certificate') && !ucy.includes('registration'));
});

test('meal days and the event window', () => {
  assert.equal(mealDaysOf(brussels()), 4);
  assert.equal(mealDaysOf(brussels({ mealDays: 3 })), 3);
  const ev = eventWindow(brussels({ eventFrom: '2026-03-11', eventTo: '2026-03-12' }));
  assert.deepEqual([ev.from, ev.until, ev.early, ev.late], ['2026-03-10', '2026-03-13', false, false]);
  assert.equal(eventWindow(brussels({ eventFrom: '2026-03-12', eventTo: '2026-03-12' })).early, true);
});

test('KIOS trips get the research-project question, and the numbers follow the form', () => {
  const list = formAnswers(brussels(), [], [sched], DEFAULT_SPLITS);
  assert.equal(list.length, 21);
  assert.deepEqual(list.slice(0, 3).map((x) => [x.n, x.key]), [['1', '1'], ['2', 'project'], ['3', '2']]);
  assert.equal(list[1].a, '915791-HERMES-CI');
  const other = formAnswers(brussels({ entity: 'ΠΟΛΥΤΕΧΝΙΚΗ ΣΧΟΛΗ' }), [], [sched], DEFAULT_SPLITS);
  assert.equal(other.length, 20);
  assert.ok(!other.some((x) => x.key === 'project'));
  assert.equal(formAnswers(brussels({ advance: true }), [], [sched], DEFAULT_SPLITS, FORMS.after).map((x) => x.key).join(), 'a1,aproject,a2,a3,a9');
});

test('the project is matched from the trip’s project name', () => {
  assert.equal(KIOS_PROJECTS.length, 46);
  assert.equal(projectChoice({ project: 'WaterSAFE' }), '914660-WaterSAFE');
  assert.equal(projectChoice({ project: 'Water Futures' }), '911969-Water-Futures ERC');
  assert.equal(projectChoice({ project: '914936' }), '914936-SPRING (MSDN)');
  assert.equal(projectChoice({ project: 'HERMES-CI', formProject: '914660-WaterSAFE' }), '914660-WaterSAFE');
  assert.equal(projectChoice({ project: 'xy' }), '');
});

test('pre-filled link carries the answers by question id', () => {
  const t = brussels({ airport: 'car' });
  const answers = formAnswers(t, [], [sched], DEFAULT_SPLITS);
  const url = new URL(prefillUrl(FORMS.single, answers));
  assert.equal(url.origin + url.pathname, 'https://forms.cloud.microsoft/pages/responsepage.aspx');
  assert.equal(url.searchParams.get('id'), 'tObRjayNjkCNjWdT6YAFMHQ8ujmUuqFEj_3klzBn-7VUNkNCOTZBNjBSSklDUVpGUTBXMEtQSVQwTS4u');
  assert.equal(url.searchParams.get('r8581365f646e498eb72069eed708be23'), '"Κέντρο Aριστείας για Έρευνα και Καινοτομία - «ΚΟΙΟΣ»"');
  assert.equal(url.searchParams.get('r604fc20fa2dc4148b9e984cc8dc0a3ca'), '"915791-HERMES-CI"');
  assert.equal(url.searchParams.get('rc560944991be4923b950c63baf9ba196'), '2026-03-10');
  assert.equal(url.searchParams.get('raeb541b608e24f6a91f176c3c8117ec1'), '3');
  assert.equal(url.searchParams.get('rfa67f4a8bc4f4aaaaf8dbac327ce6876'), '"Διαδρομή προς και από το αεροδρόμιο (Χ2) - χωρίς στάθμευση"');
  assert.equal(url.searchParams.get('rd8a68165d0e948dc900716228520b71e'), 'Steering committee');
  assert.equal(url.searchParams.get('r4bf58c73bda9472d8bcaa4e2cf360a05'), null);   // empty answers are left out
  assert.equal(FORMS.before.link, FORMS.single.link);   // the advance link opens the same form
});

test('a project missing from the form’s list can be typed', () => {
  const t = brussels({ formProject: OTHER_PROJECT, formProjectOther: '916000-NEWPROJECT', formComments: 'Taxi receipts in cash.' });
  const a = A(t);
  assert.equal(a.project.a, '916000-NEWPROJECT');
  assert.ok(!a.project.missing);
  assert.match(a.project.note, /Not in the form’s list/);
  assert.equal(a['20'].a, 'Ερευνητικό έργο: 916000-NEWPROJECT (δεν περιλαμβάνεται στη λίστα της φόρμας)\nTaxi receipts in cash.');
  const url = new URL(prefillUrl(FORMS.single, formAnswers(t, [], [sched], DEFAULT_SPLITS)));
  assert.equal(url.searchParams.get('r604fc20fa2dc4148b9e984cc8dc0a3ca'), null);   // no such option in the form
  assert.match(url.searchParams.get('r9adf30b85570483ebd0c612c6ec7c4d2'), /916000-NEWPROJECT/);
  assert.ok(A(brussels({ formProject: OTHER_PROJECT, formProjectOther: '' })).project.missing);
  assert.equal(A(brussels({ formProject: OTHER_PROJECT, formProjectOther: 'X', entity: 'ΠΟΛΥΤΕΧΝΙΚΗ ΣΧΟΛΗ' }))['20'].a, '');
});

test('Άρθρο: “KIOS funding” for KIOS trips unless another is written', () => {
  assert.equal(A(brussels({ article: '' }))['2'].a, 'KIOS funding');
  assert.equal(A(brussels({ article: '3.2.1' }))['2'].a, '3.2.1');
  assert.ok(A(brussels({ article: '', entity: 'ΠΟΛΥΤΕΧΝΙΚΗ ΣΧΟΛΗ' }))['2'].missing);
});
