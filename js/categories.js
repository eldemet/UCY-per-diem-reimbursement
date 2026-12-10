// Document categories for a reimbursement request, in travel order.
export const CATEGORIES = [
  {
    key: 'parking', title: 'Parking', icon: 'parking', expense: true,
    hint: 'Airport parking ticket(s) and the bank receipt for the payment.',
    slots: [{ key: 'ticket', label: 'Parking tickets' }, { key: 'bank', label: 'Bank receipt' }],
  },
  {
    key: 'tickets', title: 'Ticket booking', icon: 'ticket', expense: true,
    hint: 'Flight, train or ferry booking confirmations. Add one per booking.',
    slots: [{ key: 'booking', label: 'Bookings' }],
  },
  {
    key: 'boarding', title: 'Boarding passes', icon: 'boarding', expense: false,
    hint: 'Every boarding pass, outbound and return.',
    slots: [{ key: 'pass', label: 'Boarding passes' }],
  },
  {
    key: 'toDest', title: 'Airport to destination', icon: 'transfer', expense: true,
    hint: 'Taxi, train or bus receipts on arrival, plus the bank receipt.',
    slots: [{ key: 'receipt', label: 'Transport receipts' }, { key: 'bank', label: 'Bank receipt' }],
  },
  {
    key: 'agenda', title: 'Meeting agenda', icon: 'agenda', expense: false,
    hint: 'The agenda or programme that shows the purpose and dates of the trip.',
    slots: [{ key: 'agenda', label: 'Agenda' }],
  },
  {
    key: 'toAirport', title: 'Destination to airport', icon: 'transferBack', expense: true,
    hint: 'Taxi, train or bus receipts on the way back, plus the bank receipt.',
    slots: [{ key: 'receipt', label: 'Transport receipts' }, { key: 'bank', label: 'Bank receipt' }],
  },
  {
    key: 'hotel', title: 'Hotel', icon: 'hotel', expense: true,
    hint: 'Booking confirmation, the hotel invoice and the bank receipt.',
    slots: [{ key: 'booking', label: 'Booking' }, { key: 'invoice', label: 'Invoice' }, { key: 'bank', label: 'Bank receipt' }],
  },
  {
    key: 'other', title: 'Other documents', icon: 'other', expense: true, optional: true,
    hint: 'Registration fees, visas, or anything that does not fit above.',
    slots: [{ key: 'doc', label: 'Documents' }],
  },
];

export const CAT = Object.fromEntries(CATEGORIES.map((c) => [c.key, c]));

/** Slots that still need a file (ignores categories marked not applicable and optional ones). */
export function missingSlots(trip, files) {
  const out = [];
  for (const c of CATEGORIES) {
    if (c.optional || trip.na?.[c.key]) continue;
    for (const s of c.slots) {
      if (!files.some((f) => f.category === c.key && f.slot === s.key)) out.push({ category: c, slot: s });
    }
  }
  return out;
}

export function slotCount(trip) {
  return CATEGORIES.filter((c) => !c.optional && !trip.na?.[c.key]).reduce((n, c) => n + c.slots.length, 0);
}

// ---- Guessing a category from a file path (used when importing ZIPs not made by this app)
const RULES = [
  { re: /boarding|bording|bpass|board[\s_-]?pass/i, cat: 'boarding', slot: 'pass' },
  { re: /agenda|programme|program\b|schedule/i, cat: 'agenda', slot: 'agenda' },
  { re: /park/i, cat: 'parking' },
  { re: /hotel|accommodation|booking\.com|airbnb|ξενοδοχ/i, cat: 'hotel' },
  { re: /taxi|uber|bolt|train|bus\b|metro|transfer|shuttle|ταξί/i, cat: 'toDest' },
  { re: /e-?ticket|itinerary|flight|airline|aegean|ryanair|wizz|lufthansa|easyjet|cyprus ?airways|ticket|εισιτ/i, cat: 'tickets', slot: 'booking' },
];

export function guessCategory(path) {
  const p = path.toLowerCase();
  const isBank = /bank|statement|card|τράπεζ|payment|receipt.*bank/.test(p);
  const isInvoice = /invoice|τιμολ|folio/.test(p);
  let cat = 'other', slot = 'doc';
  for (const r of RULES) {
    if (r.re.test(p)) { cat = r.cat; slot = r.slot; break; }
  }
  const c = CAT[cat];
  if (!slot) {
    if (cat === 'hotel') slot = isBank ? 'bank' : isInvoice ? 'invoice' : 'booking';
    else if (cat === 'parking') slot = isBank ? 'bank' : 'ticket';
    else if (cat === 'toDest' || cat === 'toAirport') slot = isBank ? 'bank' : 'receipt';
    else slot = c.slots[0].key;
  }
  if (/back|return|to[\s_-]?airport|departure/i.test(p) && cat === 'toDest') cat = 'toAirport';
  return { category: cat, slot };
}
