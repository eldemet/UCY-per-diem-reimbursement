// Document categories for a reimbursement request, in the order of the UCY form's attachments
// (Επισυναπτόμενο 1–8). Each slot names the attachment it goes to on each electronic form:
//   att     the single submission after the trip ("Ενιαία Υποβολή Στοιχείων Ταξιδιού", form 1)
//   before  the advance-payment form before departure (form 2)
//   after   the form after return that settles an advance ("Μετά την Επιστροφή", form 3)

export const CATEGORIES = [
  {
    key: 'tickets', title: 'Air ticket', icon: 'ticket', expense: true,
    hint: 'The invoice or travel-agency receipt (economy class), the e-ticket or itinerary, and the bank receipt if you paid it yourself.',
    slots: [
      { key: 'invoice', label: 'Invoice / agency receipt', att: 1, before: 1 },
      { key: 'eticket', label: 'E-ticket / itinerary', att: 2, before: 2 },
      { key: 'bank', label: 'Bank receipt', att: 1, before: 1, optional: true },
    ],
  },
  {
    key: 'boarding', title: 'Boarding passes', icon: 'boarding', expense: false,
    hint: 'Every boarding pass, outbound and return.',
    slots: [{ key: 'pass', label: 'Boarding passes', att: 3, after: 6 }],
  },
  {
    key: 'parking', title: 'Airport parking in Cyprus', icon: 'parking', expense: true,
    hint: 'The parking receipt and the bank receipt. Parking is paid up to €50, plus €30 for using your car.',
    slots: [{ key: 'ticket', label: 'Parking receipt', att: 4, after: 4 }, { key: 'bank', label: 'Bank receipt', att: 4, after: 4 }],
  },
  {
    key: 'cyTransport', title: 'Taxi or bus in Cyprus', icon: 'transfer', expense: true, optional: true,
    hint: 'Taxi or bus to and from the airport in Cyprus: receipts, plus the bank receipt if paid by card.',
    slots: [{ key: 'receipt', label: 'Receipts', att: 4, after: 4 }, { key: 'bank', label: 'Bank receipt', att: 4, after: 4, optional: true }],
  },
  {
    key: 'toDest', title: 'Airport to destination', icon: 'transfer', expense: true,
    hint: 'Taxi, train or bus from the airport to the hotel: receipts, plus the bank receipt.',
    slots: [{ key: 'receipt', label: 'Transport receipts', att: 5, after: 5 }, { key: 'bank', label: 'Bank receipt', att: 5, after: 5 }],
  },
  {
    key: 'toAirport', title: 'Destination to airport', icon: 'transferBack', expense: true,
    hint: 'Taxi, train or bus from the hotel back to the airport: receipts, plus the bank receipt.',
    slots: [{ key: 'receipt', label: 'Transport receipts', att: 5, after: 5 }, { key: 'bank', label: 'Bank receipt', att: 5, after: 5 }],
  },
  {
    key: 'otherCity', title: 'Travel to another city', icon: 'train', expense: true, optional: true,
    hint: 'Train or bus tickets, if the trip needed travel to a different city, plus the bank receipt.',
    slots: [{ key: 'receipt', label: 'Tickets / receipts', att: 5, after: 5 }, { key: 'bank', label: 'Bank receipt', att: 5, after: 5, optional: true }],
  },
  {
    key: 'agenda', title: 'Programme / invitation', icon: 'agenda', expense: false,
    hint: 'Conference programme, acceptance email or invitation, showing the place, the dates and your name.',
    slots: [{ key: 'agenda', label: 'Programme or invitation', att: 6, before: 6 }],
  },
  {
    key: 'certificate', title: 'Certificate of attendance', icon: 'certificate', expense: false, optional: true,
    hint: 'Certificate of attendance or conference badge, where there is one.',
    slots: [{ key: 'cert', label: 'Certificate or badge', att: 7, after: 7 }],
  },
  {
    key: 'registration', title: 'Registration fee', icon: 'badge', expense: true, optional: true,
    hint: 'Invoice or receipt for the conference registration, in your name and “University of Cyprus”, plus the bank receipt.',
    slots: [{ key: 'invoice', label: 'Invoice / receipt', att: 8, before: 8 }, { key: 'bank', label: 'Bank receipt', att: 8, before: 8 }],
  },
  {
    key: 'acknowledgment', title: 'Paper, poster or slides', icon: 'easel', expense: false, optional: true,
    hint: 'What you presented, showing the correct funding acknowledgement.',
    slots: [{ key: 'doc', label: 'Paper / poster / slides', att: 8, after: 8 }],
  },
  {
    key: 'hotel', title: 'Hotel', icon: 'hotel', expense: true,
    hint: 'Booking confirmation, the hotel invoice and the bank receipt.',
    hintUcy: 'Not needed under the UCY policy: the overnight allowance is paid without receipts. Add them only for an exception approved before the trip.',
    optionalIf: (trip) => (trip?.rules || 'capped') === 'ucy',
    slots: [{ key: 'booking', label: 'Booking', att: 8, before: 8 }, { key: 'invoice', label: 'Invoice', att: 8, after: 8 }, { key: 'bank', label: 'Bank receipt', att: 8, after: 8 }],
  },
  {
    key: 'other', title: 'Other documents', icon: 'other', expense: true, optional: true,
    hint: 'Visa, poster printing, or anything that does not fit above.',
    slots: [{ key: 'doc', label: 'Documents', att: 8, after: 8 }],
  },
];

export const CAT = Object.fromEntries(CATEGORIES.map((c) => [c.key, c]));

/** Older versions kept e-tickets as "tickets: booking". */
export const SLOT_RENAMES = { 'tickets:booking': 'tickets:eticket' };
export function migrateSlot(f) {
  const to = SLOT_RENAMES[`${f.category}:${f.slot}`];
  if (!to) return null;
  const [category, slot] = to.split(':');
  return { category, slot };
}

export const isOptional = (c, trip) => Boolean(c.optional || c.optionalIf?.(trip));
export const categoryHint = (c, trip) => (c.hintUcy && (trip?.rules || 'capped') === 'ucy' ? c.hintUcy : c.hint);

/** Slots that still need a file (ignores items marked not needed, optional items and optional slots). */
export function missingSlots(trip, files) {
  const out = [];
  for (const c of CATEGORIES) {
    if (isOptional(c, trip) || trip.na?.[c.key]) continue;
    for (const s of c.slots) {
      if (s.optional) continue;
      if (!files.some((f) => f.category === c.key && f.slot === s.key)) out.push({ category: c, slot: s });
    }
  }
  return out;
}

export function slotCount(trip) {
  return CATEGORIES.filter((c) => !isOptional(c, trip) && !trip.na?.[c.key])
    .reduce((n, c) => n + c.slots.filter((s) => !s.optional).length, 0);
}

// ---- Documents waiting to be sorted live in a pseudo-item "inbox"
export const INBOX = 'inbox';

/** "hotel:bank" -> "Hotel: bank receipt" */
export function typeLabel(value) {
  const [ck, sk] = String(value || '').split(':');
  const c = CAT[ck];
  if (!c) return '';
  const s = c.slots.find((x) => x.key === sk);
  return c.slots.length > 1 && s ? `${c.title}: ${s.label.charAt(0).toLowerCase()}${s.label.slice(1)}` : c.title;
}

/** <option>s for every item and slot, grouped by item. */
export function typeOptions(selected) {
  const esc = (t) => String(t).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  return CATEGORIES.map((c) => `<optgroup label="${esc(c.title)}">${c.slots.map((s) => {
    const v = `${c.key}:${s.key}`;
    return `<option value="${v}" ${v === selected ? 'selected' : ''}>${esc(typeLabel(v))}</option>`;
  }).join('')}</optgroup>`).join('');
}
