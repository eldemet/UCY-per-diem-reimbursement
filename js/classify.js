// Suggests what a document is from its file name and text. Pure functions, no DOM.
// Everything here is a suggestion: the person confirms or corrects it before filing.

const W = (re, w) => ({ re, w });

// Keyword evidence per item. Weights are rough: one strong cue (≈4–5) is enough on its own.
const EVIDENCE = {
  boarding: [W(/boarding ?pass|bordkarte|carte d.embarquement|κάρτα επιβίβασης/, 6), W(/boarding time|boarding group|boarding zone/, 3),
    W(/\bgate\b/, 1.5), W(/\bseat\b/, 1.5), W(/\bzone\b/, .5), W(/sequence|seq\.? ?no/, 1)],
  tickets: [W(/e-?ticket|electronic ticket|ticket number|ticket no/, 4), W(/itinerary|flight confirmation|booking reference|\bpnr\b|record locator/, 3),
    W(/passenger receipt|your flight|flight details|fare (basis|details)|baggage allowance/, 2),
    W(/aegean|ryanair|wizz ?air|lufthansa|easyjet|austrian airlines|swiss intl|\bklm\b|air france|cyprus airways|british airways|emirates|turkish airlines|eurowings|tus airways|trainline|eurostar|deutsche bahn|sncf|renfe|trenitalia/, 2.5),
    W(/travel agen|πρακτορείο|ταξιδιωτικ/, 3), W(/air ?ticket|airfare|αεροπορικό εισιτήριο/, 3),
    W(/\bflight\b/, 1), W(/\bticket\b/, 1.5)],
  parking: [W(/parking|car ?park|park ?(&|and) ?fly|στάθμευση/, 5), W(/entry time|exit time|plate|licen[cs]e plate/, 1.5)],
  hotel: [W(/booking\.com|hotels\.com|expedia|airbnb|agoda/, 4), W(/\bhotel\b|ξενοδοχ/, 3), W(/check-?in|check-?out|arrival date|departure date/, 1.5),
    W(/\bnights?\b|\broom\b|accommodation|guest name|city tax|tourist tax/, 1.5)],
  transfer: [W(/\btaxi\b|ταξί|uber|\bbolt\b|free ?now|cabify|\blyft\b|careem|beat/, 4), W(/airport express|shuttle|transfer/, 3),
    W(/\btrain\b|\bmetro\b|subway|\bbus\b|\btram\b|\bfare\b|\bride\b|trip with/, 1.5)],
  agenda: [W(/agenda|programme|\bprogram\b|πρόγραμμα/, 5), W(/invitation|letter of invitation|πρόσκληση|notification of acceptance|has been accepted|paper acceptance/, 4),
    W(/workshop|meeting|session|coffee break|lunch break|kick-?off|plenary|welcome/, 1)],
  certificate: [W(/certificate of (attendance|participation)|attendance certificate|participation certificate|βεβαίωση (συμμετοχής|παρακολούθησης)|πιστοποιητικό (συμμετοχής|παρακολούθησης)/, 7),
    W(/this is to certify|hereby certif|has (attended|participated)|attended the|participated in/, 3), W(/\bcertificate\b|\bbadge\b/, 2)],
  registration: [W(/registration (fee|confirmation|receipt|invoice)|conference fee|delegate fee|early[- ]bird|τέλη εγγραφής|εγγραφή συνεδρίου/, 6),
    W(/\bregistration\b|\bregistrant\b|\bdelegate\b|\battendee\b/, 2)],
  acknowledgment: [W(/acknowledge?ments?/, 4), W(/funded by|grant agreement|grant no|horizon (2020|europe)|co-?funded|european union|research and innovation foundation/, 2),
    W(/\babstract\b/, 1), W(/\breferences\b/, 1), W(/\bkeywords\b/, 1), W(/\bposter\b/, 1.5)],
  other: [W(/\bvisa application|\be-?visa\b|travel insurance|poster printing/, 4)],
};
// Taxis and buses in Cyprus (to and from Larnaca or Paphos airport) are claimed separately from those abroad
const CYPRUS = /\b(cyprus|larnaca|larnaka|paphos|pafos|nicosia|lefkosia|limassol|lemesos|ayia napa|protaras)\b|κύπρο|λάρνακα|πάφο|λευκωσία|λεμεσό/;
const ETICKET = /e-?ticket|electronic ticket|ticket number|ticket no|itinerary|boarding|baggage allowance|fare basis/;
const BANK = [W(/bank ?(receipt|statement)|card ?statement/, 5), W(/card (ending|number|no)|\*{2,}\s?\d{4}|x{4}\s?\d{4}/, 3),
  W(/transaction|authori[sz]ation|approval code|merchant|terminal id|\bdebit\b|credit card/, 2),
  W(/\bvisa\b|mastercard|maestro|\bamex\b|american express|\biban\b|revolut|bank of cyprus|hellenic bank|eurobank|τράπεζα|συναλλαγή/, 1.5)];
const INVOICE = /invoice|folio|tax receipt|receipt no|τιμολόγιο|απόδειξη/;
const BOOKING = /booking confirmation|reservation|confirmation number|your booking|booking number|booking details/;
const BACK = /to (the )?airport|back|return|departure|inbound/;

function score(rules, s, factor = 1) {
  let total = 0; const hits = [];
  for (const { re, w } of rules) {
    const m = s.match(re);
    if (m) { total += w * factor; hits.push(m[0]); }
  }
  return { total, hits };
}

// ---------------------------------------------------------------- dates
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
  january: 1, february: 2, march: 3, april: 4, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 };
const pad = (n) => String(n).padStart(2, '0');

function validDate(y, m, d, now = new Date()) {
  if (y < 100) y += 2000;
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  if (y < 2015 || y > now.getFullYear() + 2) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** All dates found in a text, in order of appearance, as ISO strings. Day-first for numeric dates. */
export function findDates(text) {
  const out = [];
  const add = (idx, iso) => { if (iso) out.push({ idx, iso }); };
  const s = text;
  let m;
  const reIso = /\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/g;
  while ((m = reIso.exec(s))) add(m.index, validDate(+m[1], +m[2], +m[3]));
  const reNum = /\b(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})\b/g;
  while ((m = reNum.exec(s))) {
    let d = +m[1], mo = +m[2];
    if (mo > 12 && d <= 12) [d, mo] = [mo, d]; // obviously month-first
    add(m.index, validDate(+m[3], mo, d));
  }
  const reDmy = /\b(\d{1,2})[\s-]?([A-Za-z]{3,9})\.?[\s-]?(\d{4}|\d{2})\b/g;   // 10 Mar 2026, 10-MAR-26, 10MAR26
  while ((m = reDmy.exec(s))) { const mo = MONTHS[m[2].toLowerCase()]; if (mo) add(m.index, validDate(+m[3], mo, +m[1])); }
  const reMdy = /\b([A-Za-z]{3,9})\.? (\d{1,2}),? (\d{4})\b/g;               // March 10, 2026
  while ((m = reMdy.exec(s))) { const mo = MONTHS[m[1].toLowerCase()]; if (mo) add(m.index, validDate(+m[3], mo, +m[2])); }
  return out.sort((a, b) => a.idx - b.idx).map((x) => x.iso);
}

function pickDate(text) {
  const lower = text.toLowerCase();
  const near = lower.search(/(invoice|transaction|issue|payment|travel|flight|booking)? ?date/);
  if (near >= 0) {
    const after = findDates(text.slice(near, near + 80));
    if (after.length) return after[0];
  }
  return findDates(text)[0] || '';
}

// ---------------------------------------------------------------- amounts
const CUR_TOKEN = '(€|£|\\$|EUR|GBP|USD|CHF|SEK|NOK|DKK|PLN|CZK|HUF|RON|TRY|JPY|ILS|AED|CAD|AUD)';
const SYMBOL = { '€': 'EUR', '£': 'GBP', '$': 'USD' };
const normCur = (c) => (c ? SYMBOL[c] || c.toUpperCase() : '');

/** "1.234,56" / "1,234.56" / "420,00" / "420" -> number */
export function parseNumber(str) {
  let s = String(str).replace(/[\s'’]/g, '');
  if (!s) return NaN;
  const lastComma = s.lastIndexOf(','), lastDot = s.lastIndexOf('.');
  if (lastComma >= 0 && lastDot >= 0) {
    const dec = lastComma > lastDot ? ',' : '.';
    s = s.split(dec === ',' ? '.' : ',').join('').replace(dec, '.');
  } else if (lastComma >= 0) {
    s = /,\d{1,2}$/.test(s) ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (lastDot >= 0 && /^\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, '');
  }
  return Number(s);
}

const NUM = '(\\d{1,3}(?:[.,\\s]\\d{3})+(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?)';
const TOTAL_LABEL = /(grand total|total amount|amount paid|total paid|total due|amount due|balance due|total charged|total price|total cost|amount charged|\btotal\b|\bamount\b|σύνολο|πληρωτέο|ποσό)/gi;

/** The most likely amount paid: the largest value printed next to a "total"-type label. */
export function findAmount(text) {
  const cands = [];
  let m;
  TOTAL_LABEL.lastIndex = 0;
  while ((m = TOTAL_LABEL.exec(text))) {
    const window = text.slice(m.index + m[0].length, m.index + m[0].length + 48);
    const mm = window.match(new RegExp(`^[^\\d€£$\\n]{0,24}?${CUR_TOKEN}?\\s?${NUM}\\s?${CUR_TOKEN}?`, 'i'));
    if (!mm) continue;
    const value = parseNumber(mm[2]);
    if (!Number.isFinite(value) || value <= 0 || value > 100000) continue;
    cands.push({ value, currency: normCur(mm[1] || mm[3]), strong: /total|paid|due|charged|σύνολο|πληρωτέο/i.test(m[0]) });
  }
  if (!cands.length) return null;
  const pool = cands.some((c) => c.strong) ? cands.filter((c) => c.strong) : cands;
  return pool.reduce((a, b) => (b.value > a.value ? b : a));
}

function dominantCurrency(text) {
  const counts = {};
  const re = new RegExp(CUR_TOKEN, 'g');
  let m;
  while ((m = re.exec(text))) { const c = normCur(m[1]); counts[c] = (counts[c] || 0) + 1; }
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
}

// ---------------------------------------------------------------- route & vendor
const NOT_AIRPORTS = new Set(['THE', 'AND', 'FOR', 'EUR', 'USD', 'GBP', 'VAT', 'PDF', 'TAX', 'FEE', 'NET', 'QTY', 'REF', 'PNR', 'ETA', 'ETD', 'ALL', 'NOT', 'YOU', 'ONE', 'TWO', 'DAY', 'WAY', 'NEW', 'SEQ', 'ZONE', 'GATE', 'SEAT', 'TOTAL']);
export const CY_AIRPORTS = ['LCA', 'PFO', 'ECN'];

export function findRoute(text) {
  const re = /\b([A-Z]{3})\s?(?:-|–|—|→|>|\/|to)\s?([A-Z]{3})\b/g;
  const pairs = [];
  let m;
  while ((m = re.exec(text))) {
    if (NOT_AIRPORTS.has(m[1]) || NOT_AIRPORTS.has(m[2]) || m[1] === m[2]) continue;
    pairs.push({ from: m[1], to: m[2] });
  }
  return pairs.find((p) => CY_AIRPORTS.includes(p.from) || CY_AIRPORTS.includes(p.to)) || pairs[0] || null;
}

const VENDORS = [
  [/booking\.com/i, 'Booking.com'], [/airbnb/i, 'Airbnb'], [/expedia/i, 'Expedia'], [/hotels\.com/i, 'Hotels.com'],
  [/aegean/i, 'Aegean Airlines'], [/ryanair/i, 'Ryanair'], [/wizz ?air/i, 'Wizz Air'], [/lufthansa/i, 'Lufthansa'],
  [/easyjet/i, 'easyJet'], [/cyprus airways/i, 'Cyprus Airways'], [/british airways/i, 'British Airways'], [/emirates/i, 'Emirates'],
  [/turkish airlines/i, 'Turkish Airlines'], [/austrian airlines/i, 'Austrian Airlines'], [/air france/i, 'Air France'], [/\bklm\b/i, 'KLM'],
  [/eurowings/i, 'Eurowings'], [/tus airways/i, 'TUS Airways'], [/\buber\b/i, 'Uber'], [/\bbolt\b/i, 'Bolt'], [/free ?now/i, 'FREENOW'],
  [/hermes airports/i, 'Hermes Airports'], [/trainline/i, 'Trainline'], [/eurostar/i, 'Eurostar'], [/deutsche bahn/i, 'Deutsche Bahn'],
  [/sncf/i, 'SNCF'], [/renfe/i, 'Renfe'], [/trenitalia/i, 'Trenitalia'], [/marriott/i, 'Marriott'], [/hilton/i, 'Hilton'],
  [/novotel/i, 'Novotel'], [/\bibis\b/i, 'ibis'], [/radisson/i, 'Radisson'], [/holiday inn/i, 'Holiday Inn'], [/nh hotel/i, 'NH Hotels'],
  [/revolut/i, 'Revolut'], [/bank of cyprus/i, 'Bank of Cyprus'], [/hellenic bank/i, 'Hellenic Bank'], [/eurobank/i, 'Eurobank'],
];
function findVendor(text) {
  for (const [re, name] of VENDORS) if (re.test(text)) return name;
  // otherwise the first line that names a hotel
  const line = text.split('\n').map((l) => l.trim()).find((l) => /\bhotel\b/i.test(l) && l.length <= 60 && !/invoice|receipt|tax/i.test(l));
  return line || '';
}

const tidy = (s) => s.trim().replace(/\s+/g, ' ').toLowerCase().replace(/(^|[\s-])\p{L}/gu, (m) => m.toUpperCase());

/** "Merchant HOTEL AMIGO BRUSSELS" -> "Hotel Amigo Brussels" */
function findMerchant(text) {
  const m = text.match(/(?:merchant|payee|paid to|beneficiary)\s*(?:name)?[:\s]+([^\n]{3,48})/i);
  return m ? tidy(m[1]) : '';
}

// ---------------------------------------------------------------- main
const LABELS = {
  boarding: 'Boarding pass', tickets: 'Air ticket', parking: 'Parking', hotel: 'Hotel', transfer: 'Transport',
  agenda: 'Programme / invitation', certificate: 'Certificate of attendance', registration: 'Registration fee',
  acknowledgment: 'Paper, poster or slides', other: 'Other document',
};

/**
 * @param {{name: string, text?: string, trip?: {depart?: string, return?: string}}} input
 * @returns {{category: string|null, slot: string|null, confidence: number, reasons: string[],
 *            date: string, amount: number|null, currency: string, vendor: string, route: object|null, hasText: boolean}}
 */
export function classify({ name = '', text = '', trip = {} }) {
  const base = name.replace(/\.[a-z0-9]+$/i, '').replace(/[_+]+/g, ' ');
  const lowerName = base.toLowerCase();
  const lowerText = text.toLowerCase();
  const hasText = text.replace(/\s/g, '').length > 20;

  const scores = {};
  const reasons = {};
  for (const [k, rules] of Object.entries(EVIDENCE)) {
    const a = score(rules, lowerName, 1.5), b = score(rules, lowerText);
    scores[k] = a.total + b.total;
    reasons[k] = [...new Set([...a.hits, ...b.hits])];
  }
  const bankN = score(BANK, lowerName, 1.5), bankT = score(BANK, lowerText);
  const bank = bankN.total + bankT.total;
  const top = Object.keys(scores).reduce((a, b) => (scores[b] > scores[a] ? b : a));

  const date = hasText ? pickDate(text) : (findDates(base)[0] || '');
  const amt = hasText ? findAmount(text) : null;
  const currency = amt?.currency || (hasText ? dominantCurrency(text) : '');
  const vendor = findVendor(text + ' ' + base);
  const route = hasText ? findRoute(text) : findRoute(base.toUpperCase());

  let category = null, slot = null, why = [];
  if (bank >= 4 && bank >= scores[top] - 1) {
    slot = 'bank';
    if (['parking', 'hotel', 'transfer', 'tickets', 'registration'].includes(top) && scores[top] >= 2) category = top;
    why = [...new Set([...bankN.hits, ...bankT.hits]), ...(category ? reasons[top] : [])];
  } else if (scores[top] >= 3) {
    category = top; why = reasons[top];
    slot = { boarding: 'pass', tickets: 'eticket', parking: 'ticket', agenda: 'agenda', other: 'doc', transfer: 'receipt',
      certificate: 'cert', registration: 'invoice', acknowledgment: 'doc' }[top] || null;
    if (top === 'hotel') slot = INVOICE.test(lowerText + ' ' + lowerName) ? 'invoice' : BOOKING.test(lowerText + ' ' + lowerName) ? 'booking' : 'invoice';
    if (top === 'tickets') {
      const both = lowerText + ' ' + lowerName;
      // an agency invoice can quote the ticket number, so weigh the cues rather than take the first
      const inv = [/invoice|τιμολόγιο/, /travel agen|πρακτορείο/, /\bvat\b|φ\.?π\.?α/, /receipt no|απόδειξη/, /bill to|customer|πελάτης/]
        .filter((re) => re.test(both)).length + (/invoice|τιμολόγιο/.test(lowerName) ? 2 : 0);
      const et = [/e-?ticket|electronic ticket/, /itinerary/, /baggage/, /fare basis|fare details/, /booking reference|\bpnr\b/]
        .filter((re) => re.test(both)).length + (/e-?ticket|itinerary/.test(lowerName) ? 2 : 0);
      slot = inv > et ? 'invoice' : 'eticket';
    }
  }
  if (category === 'transfer' && CYPRUS.test(lowerText + ' ' + lowerName)) {
    category = 'cyTransport';
  } else if (category === 'transfer') {
    const back = BACK.test(lowerName) || (date && trip.return && date >= trip.return) || (date && trip.depart && trip.return && date > trip.depart && BACK.test(lowerText));
    category = back ? 'toAirport' : 'toDest';
  }
  const best = category ? scores[top] : bank;
  const confidence = Math.max(0, Math.min(1, best / 8));
  const label = category ? LABELS[top] || category : slot === 'bank' ? 'Bank receipt' : '';
  let desc = vendor;
  if (route && (category === 'boarding' || category === 'tickets')) desc = [vendor, `${route.from} → ${route.to}`].filter(Boolean).join(', ');
  if (slot === 'bank') { const merchant = hasText ? findMerchant(text) : ''; if (merchant) desc = [merchant, vendor].filter(Boolean).join(', '); }
  return {
    category, slot, confidence, label,
    reasons: why.slice(0, 4),
    date, amount: amt ? amt.value : null, currency, vendor, desc, route, hasText,
  };
}

/** Trip dates and destination suggested by dated boarding passes / tickets. */
export function suggestTripFromDocs(files) {
  // Boarding passes and e-tickets carry travel dates; invoices and bank receipts carry the date they were issued.
  const sorted = (f) => f.category && f.category !== 'inbox';
  const cat = (f) => (sorted(f) ? f.category : f.suggestion?.category);
  const slot = (f) => (sorted(f) ? f.slot : f.suggestion?.slot);
  const isPass = (f) => cat(f) === 'boarding';
  const isTravel = (f) => isPass(f) || (cat(f) === 'tickets' && ['eticket', 'booking', undefined].includes(slot(f)));
  const passes = files.filter(isPass);
  const travel = passes.length >= 2 ? passes : files.filter(isTravel);
  const dates = travel.map((f) => f.date || f.suggestion?.date).filter(Boolean).sort();
  const routes = travel.map((f) => f.suggestion?.route).filter(Boolean);
  const out = routes.find((r) => CY_AIRPORTS.includes(r.from)) || null;
  const back = routes.find((r) => CY_AIRPORTS.includes(r.to)) || null;
  return {
    depart: dates[0] || '',
    return: dates.length > 1 ? dates[dates.length - 1] : '',
    origin: out?.from || back?.to || '',
    destCode: out?.to || back?.from || '',
  };
}
