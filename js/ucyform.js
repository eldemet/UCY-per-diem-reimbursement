// The University of Cyprus electronic travel forms (Microsoft Forms, policy 228/2026, section H–I):
// their questions, attachments and limits, and the answers worked out from a trip.
// Pure functions, no DOM.
import { CATEGORIES, CAT, typeLabel } from './categories.js';
import { computeTrip, mealDaysOf, mealsProvidedOf, tripNights, rulesOf } from './trip.js';
import { OFFICIAL_DATASET_URL } from './official.js';

export const LINKS = {
  single: 'https://forms.cloud.microsoft/pages/responsepage.aspx?id=tObRjayNjkCNjWdT6YAFMHQ8ujmUuqFEj_3klzBn-7VUNkNCOTZBNjBSSklDUVpGUTBXMEtQSVQwTS4u&route=shorturl',
  before: 'https://forms.cloud.microsoft/e/iWgqw53wSD',
  after: 'https://forms.cloud.microsoft/e/71rjULWBAZ',
  rates: OFFICIAL_DATASET_URL,
};

/** Τμήμα / Οντότητα, as listed in the form. */
export const ENTITIES = [
  'ΣΧΟΛΗ ΑΝΘΡΩΠΙΣΤΙΚΩΝ ΕΠΙΣΤΗΜΩΝ', 'ΙΑΤΡΙΚΗ ΣΧΟΛΗ', 'ΣΧΟΛΗ ΘΕΤΙΚΩΝ ΚΑΙ ΕΦΑΡΜΟΣΜΕΝΩΝ ΕΠΙΣΤΗΜΩΝ',
  'ΣΧΟΛΗ ΚΟΙΝΩΝΙΚΩΝ ΕΠΙΣΤΗΜΩΝ ΚΑΙ ΕΠΙΣΤΗΜΩΝ ΤΗΣ ΑΓΩΓΗΣ', 'ΣΧΟΛΗ ΜΕΤΑΠΤΥΧΙΑΚΩΝ ΣΠΟΥΔΩΝ',
  'ΣΧΟΛΗ ΟΙΚΟΝΟΜΙΚΩΝ ΕΠΙΣΤΗΜΩΝ ΚΑΙ ΔΙΟΙΚΗΣΗΣ', 'ΠΟΛΥΤΕΧΝΙΚΗ ΣΧΟΛΗ', 'ΦΙΛΟΣΟΦΙΚΗ ΣΧΟΛΗ',
  'Κέντρο Αριστείας για Βιοτράπεζα και Βιοϊατρική Έρευνα', 'Κέντρο Aριστείας για Έρευνα και Καινοτομία - «ΚΟΙΟΣ»',
  'Κέντρο Αριστείας PHAETHON', 'Σχολείο Ελληνικής Γλώσσας', 'Ερευνητική Μονάδα Μεσαιωνικών Τεχνών και Τελετουργιών (ΕΜοΜεΤ)',
  'Ερευνητική Μονάδα Αρχαιολογίας', 'ΝΗΡΕΑΣ - Διεθνές Ερευνητικό Κέντρο Νερού', 'Ερευνητικό Κέντρο «EMPHASIS»',
  'Eρευνητική Μονάδα Ενεργειακής Αειφορίας - FOSS', 'Κέντρο Οικονομικών Ερευνών', 'Κέντρο Εφαρμοσμένης Νευροεπιστήμης',
  'Ωκεανογραφικό Κέντρο', 'Κέντρο Ερευνών Μοριακής Ιατρικής', 'Κέντρο Γλωσσών', 'Διοικητικές Υπηρεσίες (ταξίδια)',
  'Τμήμα Πληροφορικής - Ερευνητικά', 'Τμήμα Αρχιτεκτονικής - Ερευνητικά', 'ΒΙΟ, ΧΗΜ, ΦΥΣ, ΜΑΣ - Ερευνητικά',
  'Ωκεανογραφικό Κέντρο - Ερευνητικά', 'ONISILOS', 'YUFE / YUFE4POSTDOCS',
];

export const AIRPORT_OPTIONS = [
  { key: '', label: 'Not set yet' },
  { key: 'car', label: 'My car, no parking (€30 lump sum)' },
  { key: 'carParking', label: 'My car with airport parking (€30 + parking up to €50)' },
  { key: 'taxi', label: 'Taxi or bus (receipts)' },
  { key: 'none', label: 'Someone drove me / no cost' },
];
const Q14 = {
  car: 'Διαδρομή προς και από το αεροδρόμιο (Χ2) - χωρίς στάθμευση',
  carParking: 'Διαδρομή προς και από το αεροδρόμιο με στάθμευση',
  other: 'Δεν εφαρμόζεται',
};

/**
 * The forms. `slotKey` is the property of a checklist slot that gives its attachment number.
 * `assumed`: the before-departure form was not available to check; it is taken to ask what the
 * single form asks, with the attachments that exist before travelling.
 */
export const FORMS = {
  single: {
    key: 'single', slotKey: 'att', link: LINKS.single, maxMB: 10,
    title: 'Ενιαία Υποβολή Στοιχείων Ταξιδιού', en: 'Single submission after the trip',
    when: 'One payment after the trip (form 1). Submit within 7 working days of returning.',
    questions: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20],
    attachments: {
      1: { title: 'Αντίγραφο τιμολογίου αεροπορικού εισιτηρίου', file: 'Τιμολόγιο αεροπορικού εισιτηρίου', en: 'Air ticket invoice', max: 4 },
      2: { title: 'Αντίγραφο αεροπορικού εισιτηρίου (eticket)', file: 'Αεροπορικό εισιτήριο eticket', en: 'E-ticket', max: 4 },
      3: { title: 'Κάρτες επιβίβασης (e-boarding pass)', file: 'Κάρτες επιβίβασης', en: 'Boarding passes', max: 10 },
      4: { title: 'Αποδείξεις μεταφορικών / στάθμευση (Κύπρος)', file: 'Μεταφορικά και στάθμευση Κύπρος', en: 'Transport and parking in Cyprus', max: 4 },
      5: { title: 'Αποδείξεις μεταφορικών στο εξωτερικό (από και προς αεροδρόμιο)', file: 'Μεταφορικά στο εξωτερικό', en: 'Transport abroad', max: 4 },
      6: { title: 'Πρόγραμμα συνεδρίου / email αποδοχής εργασίας / πρόσκληση', file: 'Πρόγραμμα - πρόσκληση', en: 'Programme or invitation', max: 4 },
      7: { title: 'Πιστοποιητικό παρακολούθησης / αποδεικτικό συμμετοχής', file: 'Πιστοποιητικό παρακολούθησης', en: 'Certificate of attendance', max: 4 },
      8: { title: 'Άλλα επισυναπτόμενα (π.χ. Τιμολόγιο εγγραφής συνεδρίου, Visa, Poster)', file: 'Άλλα επισυναπτόμενα', en: 'Other attachments', max: 4 },
    },
  },
  before: {
    key: 'before', slotKey: 'before', link: LINKS.before, maxMB: 10, assumed: true,
    title: 'Υποβολή Στοιχείων Ταξιδιού Πριν την Αναχώρηση (Προκαταβολή)', en: 'Before departure, with an advance',
    when: 'Advance payment (form 2), preferably 20 working days before departure.',
    questions: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20],
    attachments: {
      1: { title: 'Αντίγραφο τιμολογίου αεροπορικού εισιτηρίου', file: 'Τιμολόγιο αεροπορικού εισιτηρίου', en: 'Air ticket invoice', max: 4 },
      2: { title: 'Αντίγραφο αεροπορικού εισιτηρίου (eticket)', file: 'Αεροπορικό εισιτήριο eticket', en: 'E-ticket', max: 4 },
      6: { title: 'Πρόγραμμα συνεδρίου / email αποδοχής εργασίας / πρόσκληση', file: 'Πρόγραμμα - πρόσκληση', en: 'Programme or invitation', max: 4 },
      8: { title: 'Άλλα επισυναπτόμενα (π.χ. Τιμολόγιο εγγραφής συνεδρίου, Visa, Poster)', file: 'Άλλα επισυναπτόμενα', en: 'Other attachments', max: 4 },
    },
  },
  after: {
    key: 'after', slotKey: 'after', link: LINKS.after, maxMB: 10,
    title: 'Υποβολή Εξόδων Ταξιδιού – Μετά την Επιστροφή', en: 'After return, settling the advance',
    when: 'Settlement of the advance (form 3), within 7 working days of returning.',
    questions: ['a1', 'a2', 'a3', 'a9'],
    attachments: {
      4: { title: 'Αποδείξεις ταξί από/προς αεροδρόμιο', file: 'Ταξί και στάθμευση Κύπρος', en: 'Taxi and parking in Cyprus', max: 10 },
      5: { title: 'Αποδείξεις μεταφορικών στο εξωτερικό', file: 'Μεταφορικά στο εξωτερικό', en: 'Transport abroad', max: 10 },
      6: { title: 'Κάρτες επιβίβασης (e-boarding pass)', file: 'Κάρτες επιβίβασης', en: 'Boarding passes', max: 10, required: true },
      7: { title: 'Πιστοποιητικό παρακολούθησης / αποδεικτικό συμμετοχής', file: 'Πιστοποιητικό παρακολούθησης', en: 'Certificate of attendance', max: 10 },
      8: { title: 'Άλλα αποδεικτικά μετά το ταξίδι', file: 'Άλλα αποδεικτικά', en: 'Other documents after the trip', max: 10 },
    },
  },
};

/** Which forms a trip needs: one after the trip, or two around an advance. */
export const formsFor = (trip) => (trip.advance ? [FORMS.before, FORMS.after] : [FORMS.single]);

// ---------------------------------------------------------------- formatting
/** 2026-03-10 -> 10/3/2026 (the form's d/M/yyyy) */
export function formDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return `${d}/${m}/${y}`;
}

/** 250 -> "€250", 68.4 -> "€68,40" */
export function euro(n) {
  if (n === null || n === undefined || Number.isNaN(n)) return '€—';
  const r = Math.round(n * 100) / 100;
  return '€' + (Number.isInteger(r) ? String(r) : r.toFixed(2).replace('.', ','));
}

// ---------------------------------------------------------------- answers
const sumEur = (list) => (list.some((e) => e.eur === null) ? null : list.reduce((s, e) => s + e.eur, 0));

/** "Αιτούμενα έξοδα προς αποζημίωση" in the form's own example format. */
export function requestedLines(trip, computed) {
  const by = (keys) => computed.expenses.filter((e) => keys.includes(e.category.key));
  const lines = [];
  const add = (label, list, extra = '') => {
    if (!list.length) return;
    const v = sumEur(list);
    if (v === 0 && !extra) return;
    lines.push(`${label} ${euro(v)}${extra}`);
  };
  if (!trip.agencyPays) add('Αεροπορικό εισιτήριο', by(['tickets']));
  add('Μεταφορικά (Κύπρος)', by(['cyTransport']));
  const parking = by(['parking']);
  add('Στάθμευση (Κύπρος)', parking, parking.some((e) => e.note?.includes('up to')) ? ' (μέγιστο €50)' : '');
  add('Μεταφορικά (εξωτερικό)', by(['toDest', 'toAirport', 'otherCity']));
  add('Τέλη εγγραφής', by(['registration']));
  const other = by(['other']);
  add(other.map((e) => e.exp.note).filter(Boolean).join(', ') || 'Άλλα έξοδα', other);
  if (rulesOf(trip) === 'capped') {
    if (computed.hotel.eur > 0) lines.push(`Διαμονή (πραγματικό κόστος, εγκεκριμένη εξαίρεση) ${euro(computed.hotel.eur)}`);
  }
  return lines;
}

/** "Άλλα έξοδα": what the other costs are, from the registration, other and poster items. */
function otherExpensesText(trip, files) {
  const parts = [];
  const has = (k) => files.some((f) => f.category === k) || (trip.expenses?.[k]?.amount > 0);
  if (has('registration')) parts.push('Τέλη εγγραφής συνεδρίου (τιμολόγιο)');
  const descs = files.filter((f) => f.category === 'other').map((f) => f.desc).filter(Boolean);
  if (has('other')) parts.push(descs.length ? [...new Set(descs)].join(', ') : 'Άλλα έξοδα (δείτε επισυναπτόμενο 8)');
  if (has('otherCity')) parts.push('Μετάβαση σε άλλη πόλη');
  return parts.join('; ');
}

function destinations(trip) {
  const segs = (trip.perDiem?.segments || []).filter((s) => s.country);
  const countries = [...new Set(segs.map((s) => s.country))];
  const city = trip.destCity || segs.map((s) => s.location).find((l) => l && !/^(All areas|Elsewhere)/.test(l)) || '';
  const multi = segs.length > 1
    ? segs.map((s) => `${s.country} – ${s.location || ''}: ${s.nights} ${Number(s.nights) === 1 ? 'διανυκτέρευση' : 'διανυκτερεύσεις'}`).join('; ')
    : '';
  return { country: countries.join(', '), city, multi };
}

/**
 * Answers for one form, in its order.
 * @returns {{ n: string, q: string, en: string, a: string, required: boolean, missing: boolean, fix?: string }[]}
 */
export function formAnswers(trip, files, schedules, splits, form = FORMS.single) {
  const r = computeTrip(trip, schedules, splits);
  const dest = destinations(trip);
  const nights = (trip.perDiem?.segments || []).reduce((n, s) => n + (Number(s.nights) || 0), 0) || tripNights(trip);
  const yesNo = (b) => (b ? 'Ναι' : 'Όχι');
  const Q = {
    1: { q: 'Τμήμα / Οντότητα', en: 'Entity', a: trip.entity, required: true, fix: 'details' },
    2: { q: 'Άρθρο', en: 'Budget article', a: trip.article, required: true, fix: 'details' },
    3: { q: 'Πρόσωπο που ταξιδεύει', en: 'Traveller, only if not you', a: trip.traveller || '', required: false },
    4: { q: 'Τμήμα', en: 'Department code', a: trip.department, required: true, fix: 'details' },
    5: { q: 'Ημερομηνία έναρξης ταξιδιού', en: 'Start date', a: formDate(trip.depart), required: true, fix: 'details' },
    6: { q: 'Ημερομηνία λήξης ταξιδιού', en: 'End date', a: formDate(trip.return), required: true, fix: 'details' },
    7: { q: 'Χώρα', en: 'Country', a: dest.country, required: true, fix: 'perdiem' },
    8: { q: 'Πόλη', en: 'City', a: dest.city, required: true, fix: 'details' },
    9: { q: 'Σε περίπτωση πέραν του ενός προορισμού παρακαλώ καταχωρείστε πληροφορίες', en: 'More than one destination', a: dest.multi, required: false },
    10: { q: 'Σκοπός ταξιδιού', en: 'Purpose', a: trip.purpose, required: true, fix: 'details' },
    11: { q: 'Αριθμός διανυκτερεύσεων', en: 'Nights', a: String(nights), required: true },
    12: { q: 'Για πόσες ημέρες αιτείστε διατροφή;', en: 'Days of meal allowance', a: String(mealDaysOf(trip)), required: true },
    13: { q: 'Δήλωση για προσφερόμενα γεύματα / δείπνα', en: 'Meals provided', a: String(mealsProvidedOf(trip)), required: true },
    14: { q: 'Χρήση Ιδιωτικού Οχήματος προς/από Αεροδρόμιο (Κύπρος)', en: 'Private car to/from the airport',
      a: trip.airport ? (Q14[trip.airport] || Q14.other) : '', required: true, fix: 'details' },
    15: { q: 'Το κόστος του αεροπορικού εισιτηρίου θα πληρωθεί προς το Πρακτορείο;', en: 'Ticket paid to the agency', a: yesNo(trip.agencyPays), required: true },
    16: { q: 'Υπεύθυνη δήλωση, χρηματοδοτείται / καλύπτεται (μερικώς ή ολικώς) από άλλο φορέα;', en: 'Funded by another body', a: yesNo(trip.otherFunding), required: true },
    17: { q: 'Κάλυψη από άλλο φορέα', en: 'Other funding details', a: trip.otherFunding ? trip.otherFundingDetails : 'Δεν εφαρμόζεται', required: true, fix: 'details' },
    18: { q: 'Άλλα έξοδα', en: 'Other expenses', a: otherExpensesText(trip, files), required: false },
    19: { q: 'Αιτούμενα έξοδα προς αποζημίωση', en: 'Amounts requested', a: requestedLines(trip, r).join('\n'), required: false },
    20: { q: 'Σχόλια / οδηγίες', en: 'Comments for the office', a: trip.formComments || '', required: false },
    a1: { n: '1', q: 'Τμήμα / Οντότητα', en: 'Entity', a: trip.entity, required: true, fix: 'details' },
    a2: { n: '2', q: 'Ημερομηνία έναρξης ταξιδιού', en: 'Start date', a: formDate(trip.depart), required: true, fix: 'details' },
    a3: { n: '3', q: 'Δήλωση για προσφερόμενα γεύματα / δείπνα', en: 'Meals provided', a: String(mealsProvidedOf(trip)), required: true },
    a9: { n: '9', q: 'Σχόλια μετά το ταξίδι / οδηγίες', en: 'Comments after the trip', a: trip.formComments || '', required: false },
  };
  return form.questions.map((k) => {
    const x = Q[k];
    const a = x.a === undefined || x.a === null ? '' : String(x.a);
    return { n: x.n || String(k), q: x.q, en: x.en, a, required: x.required, missing: x.required && !a.trim(), fix: x.fix };
  });
}

// ---------------------------------------------------------------- attachments
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const byDateName = (a, b) => (a.date || '9').localeCompare(b.date || '9') || collator.compare(a.name, b.name);

/**
 * Documents per attachment of a form, in checklist order.
 * @returns {{ n: number, title: string, file: string, en: string, max: number, docs: {f: object, label: string, category: object, slot: object}[] }[]}
 */
export function attachmentPlan(form, files, trip = {}) {
  const out = Object.entries(form.attachments).map(([n, a]) => ({ n: Number(n), ...a, docs: [] }));
  const at = Object.fromEntries(out.map((a) => [a.n, a]));
  for (const c of CATEGORIES) {
    if (trip.na?.[c.key] || hotelLeftOut(c, trip)) continue;
    for (const s of c.slots) {
      const n = s[form.slotKey];
      if (!n || !at[n]) continue;
      files.filter((f) => f.category === c.key && f.slot === s.key).sort(byDateName)
        .forEach((f) => at[n].docs.push({ f, category: c, slot: s, label: typeLabel(`${c.key}:${s.key}`) }));
    }
  }
  return out;
}

/** Under the UCY lump sum the hotel is paid without receipts, so its documents are not sent. */
export const hotelLeftOut = (c, trip) => c.key === 'hotel' && rulesOf(trip) === 'ucy';

/** Documents of the trip that no attachment of this form takes (e.g. still to sort). */
export function leftOut(form, files) {
  return files.filter((f) => {
    const c = CAT[f.category];
    const s = c?.slots.find((x) => x.key === f.slot);
    return !s || !s[form.slotKey];
  });
}

/** Plain-text version of the answers, for pasting. */
export function answersText(trip, form, answers, plan) {
  const lines = [`${form.title}`, form.link, '', ...answers.flatMap((x) => [`${x.n}. ${x.q}`, x.a ? x.a.split('\n').map((l) => `   ${l}`).join('\n') : '   —', ''])];
  lines.push('Επισυναπτόμενα', '');
  for (const a of plan) lines.push(`Επισυναπτόμενο ${a.n} – ${a.title}: ${a.docs.length ? `${a.docs.length} έγγραφ${a.docs.length === 1 ? 'ο' : 'α'}` : '—'}`);
  return lines.join('\r\n') + '\r\n';
}
