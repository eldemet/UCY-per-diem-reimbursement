// The University of Cyprus electronic travel forms (Microsoft Forms, policy 228/2026, section H–I):
// their questions, attachments and limits, and the answers worked out from a trip.
// Pure functions, no DOM.
import { CATEGORIES, CAT, typeLabel } from './categories.js';
import { computeTrip, mealDaysOf, mealsProvidedOf, tripNights, rulesOf } from './trip.js';
import { OFFICIAL_DATASET_URL } from './official.js';

const RESPONSE_PAGE = 'https://forms.cloud.microsoft/pages/responsepage.aspx?id=';
const FORM_IDS = {
  // "Ενιαία Υποβολή Στοιχείων Ταξιδιού" (v6.7): used after the trip, and before departure for an advance
  single: 'tObRjayNjkCNjWdT6YAFMHQ8ujmUuqFEj_3klzBn-7VUNkNCOTZBNjBSSklDUVpGUTBXMEtQSVQwTS4u',
  // "Υποβολή Εξόδων Ταξιδιού – Μετά την Επιστροφή"
  after: 'tObRjayNjkCNjWdT6YAFMHQ8ujmUuqFEj_3klzBn-7VUMDVSMlNLMkQzNkFCRlRZS0IyVzFIMlcxSi4u',
};
export const LINKS = {
  single: `${RESPONSE_PAGE}${FORM_IDS.single}&route=shorturl`,
  before: `${RESPONSE_PAGE}${FORM_IDS.single}&route=shorturl`,   // forms.cloud.microsoft/e/iWgqw53wSD opens the same form
  after: `${RESPONSE_PAGE}${FORM_IDS.after}&route=shorturl`,      // forms.cloud.microsoft/e/71rjULWBAZ
  rates: OFFICIAL_DATASET_URL,
};

const KIOS = 'Κέντρο Aριστείας για Έρευνα και Καινοτομία - «ΚΟΙΟΣ»';
/** "Αριθμός / Ακρωνύμιο Ερευνητικού Έργου": asked only for KIOS, as listed in the forms (Dec 2026). */
export const KIOS_PROJECTS = [
  '915791-HERMES-CI', '915247-CREAF-ICS', '915279-POWERMAX', '914519-CLIMES (MSDN)', '914936-SPRING (MSDN)', '914749-CY-ESM',
  '915061-CITADEL RANGE', '915278-Pharos - CY', '915055-SOCIAREM', '914150-EUSOME', '915003-PLEIADES', '914945-FOCAL',
  '914554-TIRAMISU', '914365-ePowerMove', '913076-URANUS ERC', '914685-FEDORA', '914290-VICTORIOUS', '914760-6G-VERSUS',
  '120020-Θεσμική Χρηματοδότηση', '914234-OMRES', '914638-AI-NYELV', '914274-HYNET', '914138-GUARDAI', '914295-CABLEGNOSIS',
  '914141-SPARROW', '911969-Water-Futures ERC', '913916-EvoRoads', '913884-AutoTRUST', '914362-COLLARIS2', '913740-TwinEU',
  '913176-ReCHARGED', '914660-WaterSAFE', '913306-ACTING', '913088-IntoDBP KoM (NIREAS)', '913735-EU-WISH', '914421-ProtectDome',
  '913128-HVDC-WISE', '914422-REACTION', '913082-CY NET TWIN', '914778-BIOCARE', '915451-NAPCORE-X', '915960-ORS Paphos',
  '915892-ΣY ΠΚ-ERNST & YOUNG', '914112-AFIIS', '913608-Limassol District Smart Living Lab', '140011-KIOS INNOVATION HUB',
];
export const asksProject = (trip) => trip?.entity === KIOS;
/** Άρθρο for trips on KIOS's own funds. */
export const KIOS_ARTICLE = 'KIOS funding';
export const articleOf = (trip) => String(trip?.article || '').trim() || (asksProject(trip) ? KIOS_ARTICLE : '');
/** "Other project": a name typed by hand, for a project missing from the form's list. */
export const OTHER_PROJECT = 'other';
export const isOtherProject = (trip) => trip?.formProject === OTHER_PROJECT;

/** The project for the form: the one chosen, a name typed under "Other project", or the one the trip's project name points to. */
export function projectChoice(trip) {
  if (isOtherProject(trip)) return String(trip.formProjectOther || '').trim();
  if (trip.formProject && KIOS_PROJECTS.includes(trip.formProject)) return trip.formProject;
  const name = String(trip.project || '').trim().toLowerCase();
  if (name.length < 3) return '';
  const norm = (s) => s.toLowerCase().replace(/^\d+-/, '').replace(/\s*\(.*\)$/, '').replace(/[^\p{L}\p{N}]+/gu, '');
  const n = name.replace(/[^\p{L}\p{N}]+/gu, '');
  return KIOS_PROJECTS.find((p) => p.toLowerCase().startsWith(name) || norm(p) === n
    || (n.length >= 4 && norm(p).length >= 4 && (n.includes(norm(p)) || norm(p).startsWith(n)))) || '';
}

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

// Microsoft Forms question ids, for pre-filled links (read from the live forms, v6.7, Dec 2026).
const SINGLE_IDS = {
  1: ['r8581365f646e498eb72069eed708be23', 'choice'], project: ['r604fc20fa2dc4148b9e984cc8dc0a3ca', 'choice'],
  2: ['r38eb37d947bc41b793915e80b5ad9b9b', 'text'], 3: ['r4bf58c73bda9472d8bcaa4e2cf360a05', 'text'], 4: ['r2d13d92502c74b7c8368c9eeb0855adf', 'text'],
  5: ['rc560944991be4923b950c63baf9ba196', 'date'], 6: ['rd02f0284211e4214bb0f03efdd865757', 'date'], 7: ['r73967e01e27543e292164e46accaa954', 'text'],
  8: ['rcabd9ec9f43946d1bb657153d4ee2d61', 'text'], 9: ['r51a86c6a1dcf4d47bc16cef9afb34ec3', 'text'], 10: ['rd8a68165d0e948dc900716228520b71e', 'text'],
  11: ['raeb541b608e24f6a91f176c3c8117ec1', 'number'], 12: ['rf065c99907bb4fd49b538ee0f9e86778', 'number'], 13: ['r36b09eac59214826a1e28ddc97434a1e', 'number'],
  14: ['rfa67f4a8bc4f4aaaaf8dbac327ce6876', 'choice'], 15: ['rb571ecc0e00045cdaf35a45702aeaba4', 'choice'], 16: ['r717f75d434a44a73b71976db2aa68b61', 'choice'],
  17: ['re606821da2104e818e2f5da26f6f880b', 'text'], 18: ['rde709f0090c640e0b8a0f39b7c30f9f4', 'text'], 19: ['rd37ccb79aa674d57aa2e50ea739da2b3', 'text'],
  20: ['r9adf30b85570483ebd0c612c6ec7c4d2', 'text'],
};
const AFTER_IDS = {
  a1: ['r5ca3ae45f2614d6b8347fb789f9b8e49', 'choice'], aproject: ['r612ff6615e7d4211bca577a17c1711e7', 'choice'],
  a2: ['r68889948cf9545e18fbd64f5f14f82e2', 'date'], a3: ['rdd4bee1ba8094eef8ba72983e6d5563a', 'number'], a9: ['r2170d051b7c94297a905b542ce62be78', 'text'],
};

/**
 * The forms. `slotKey` is the property of a checklist slot that gives its attachment number;
 * `ids` maps answers to the form's question ids, for pre-filled links.
 */
export const FORMS = {
  single: {
    key: 'single', slotKey: 'att', link: LINKS.single, formId: FORM_IDS.single, ids: SINGLE_IDS, maxMB: 10,
    title: 'Ενιαία Υποβολή Στοιχείων Ταξιδιού', en: 'Single submission after the trip',
    when: 'One payment after the trip (form 1). Submit within 7 working days of returning.',
    questions: [1, 'project', 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20],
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
    // the advance-payment link opens the single form itself; before departure only some attachments exist
    key: 'before', slotKey: 'before', link: LINKS.before, formId: FORM_IDS.single, ids: SINGLE_IDS, maxMB: 10,
    title: 'Ενιαία Υποβολή Στοιχείων Ταξιδιού', en: 'Before departure, with an advance',
    when: 'Advance payment (form 2), preferably 20 working days before departure. The same form as after a trip, with the attachments you have so far.',
    questions: [1, 'project', 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20],
    attachments: {
      1: { title: 'Αντίγραφο τιμολογίου αεροπορικού εισιτηρίου', file: 'Τιμολόγιο αεροπορικού εισιτηρίου', en: 'Air ticket invoice', max: 4 },
      2: { title: 'Αντίγραφο αεροπορικού εισιτηρίου (eticket)', file: 'Αεροπορικό εισιτήριο eticket', en: 'E-ticket', max: 4 },
      6: { title: 'Πρόγραμμα συνεδρίου / email αποδοχής εργασίας / πρόσκληση', file: 'Πρόγραμμα - πρόσκληση', en: 'Programme or invitation', max: 4 },
      8: { title: 'Άλλα επισυναπτόμενα (π.χ. Τιμολόγιο εγγραφής συνεδρίου, Visa, Poster)', file: 'Άλλα επισυναπτόμενα', en: 'Other attachments', max: 4 },
    },
  },
  after: {
    key: 'after', slotKey: 'after', link: LINKS.after, formId: FORM_IDS.after, ids: AFTER_IDS, maxMB: 10,
    title: 'Υποβολή Εξόδων Ταξιδιού – Μετά την Επιστροφή', en: 'After return, settling the advance',
    when: 'Settlement of the advance (form 3), within 7 working days of returning.',
    questions: ['a1', 'aproject', 'a2', 'a3', 'a9'],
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
    2: { q: 'Άρθρο', en: 'Budget article', a: articleOf(trip), required: true, fix: 'details' },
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
    20: { q: 'Σχόλια / οδηγίες', en: 'Comments for the office', a: commentsWithProject(trip), required: false },
    project: { q: 'Αριθμός / Ακρωνύμιο Ερευνητικού Έργου', en: 'Research project (asked for KIOS)', a: projectChoice(trip), required: true, fix: 'details', note: projectNote(trip) },
    a1: { q: 'Τμήμα / Οντότητα', en: 'Entity', a: trip.entity, required: true, fix: 'details' },
    aproject: { q: 'Αριθμός / Ακρωνύμιο Ερευνητικού Έργου', en: 'Research project (asked for KIOS)', a: projectChoice(trip), required: true, fix: 'details', note: projectNote(trip) },
    a2: { q: 'Ημερομηνία έναρξης ταξιδιού', en: 'Start date', a: formDate(trip.depart), required: true, fix: 'details', iso: trip.depart },
    a3: { q: 'Δήλωση για προσφερόμενα γεύματα / δείπνα', en: 'Meals provided', a: String(mealsProvidedOf(trip)), required: true },
    a9: { q: 'Σχόλια μετά το ταξίδι / οδηγίες', en: 'Comments after the trip', a: commentsWithProject(trip), required: false },
  };
  Q[5].iso = trip.depart; Q[6].iso = trip.return;
  // The forms number the questions they show: the project question appears only for KIOS.
  const shown = form.questions.filter((k) => !/project$/.test(String(k)) || asksProject(trip));
  return shown.map((k, i) => {
    const x = Q[k];
    const a = x.a === undefined || x.a === null ? '' : String(x.a);
    return { key: String(k), n: String(i + 1), q: x.q, en: x.en, a, iso: x.iso, required: x.required, missing: x.required && !a.trim(), fix: x.fix, note: x.note || '' };
  });
}

/** A typed project name is not one of the form's options: say so, and pass the name on in the comments. */
function projectNote(trip) {
  return asksProject(trip) && isOtherProject(trip) && projectChoice(trip)
    ? 'Not in the form’s list, which has no “Other”: choose the nearest option there. The name is added to the comments for the office.' : '';
}
function commentsWithProject(trip) {
  const c = String(trip.formComments || '').trim();
  const name = asksProject(trip) && isOtherProject(trip) ? projectChoice(trip) : '';
  return [name ? `Ερευνητικό έργο: ${name} (δεν περιλαμβάνεται στη λίστα της φόρμας)` : '', c].filter(Boolean).join('\n');
}

/**
 * Link to the form carrying the answers (Microsoft Forms pre-filled link: &r<question id>=value).
 * Microsoft Forms applies them only when the form's owner has switched on "pre-filled answers";
 * otherwise the form opens empty, as with the plain link. Files cannot be pre-filled.
 */
export function prefillUrl(form, answers) {
  if (!form.ids) return form.link;
  const params = answers.filter((x) => x.a && form.ids[x.key])
    .filter((x) => !/project$/.test(x.key) || KIOS_PROJECTS.includes(x.a))   // a typed project matches no option
    .map((x) => {
    const [id, kind] = form.ids[x.key];
    const v = kind === 'choice' ? JSON.stringify(x.a) : kind === 'date' ? (x.iso || '') : x.a;
    return v ? `&${id}=${encodeURIComponent(v)}` : '';
  }).join('');
  return `${RESPONSE_PAGE}${form.formId}${params}`;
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
  lines.push('', 'Υποβολή στη φόρμα / Submit on the form:', form.link);
  return lines.join('\r\n') + '\r\n';
}
