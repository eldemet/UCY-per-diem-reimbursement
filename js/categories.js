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

// ---- Documents waiting to be sorted live in a pseudo-item "inbox"
export const INBOX = 'inbox';

/** "hotel:bank" -> "Hotel: bank receipt" */
export function typeLabel(value) {
  const [ck, sk] = String(value || '').split(':');
  const c = CAT[ck];
  if (!c) return '';
  const s = c.slots.find((x) => x.key === sk);
  return c.slots.length > 1 && s ? `${c.title}: ${s.label.toLowerCase()}` : c.title;
}

/** <option>s for every item and slot, grouped by item. */
export function typeOptions(selected) {
  const esc = (t) => String(t).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  return CATEGORIES.map((c) => `<optgroup label="${esc(c.title)}">${c.slots.map((s) => {
    const v = `${c.key}:${s.key}`;
    return `<option value="${v}" ${v === selected ? 'selected' : ''}>${esc(typeLabel(v))}</option>`;
  }).join('')}</optgroup>`).join('');
}
