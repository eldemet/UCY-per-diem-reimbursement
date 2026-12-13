// Printable claim summary. Returns a complete HTML document (used for printing and inside ZIP exports).
import { computeTrip, fmtDate, tripLabel, STATUSES, tripNights, hotelBasisText } from './trip.js';
import { CATEGORIES, missingSlots, isOptional } from './categories.js';
import { RULES } from './perdiem.js';
import { money } from './perdiem.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Institution logos embedded in the printout (data URLs, so summary.html in a ZIP works on its own).
let LOGOS = [];
export function setSummaryLogos(list) { LOGOS = list.filter((l) => l?.src); }

export function summaryHtml(trip, files, schedules, splits) {
  const r = computeTrip(trip, schedules, splits);
  const missing = missingSlots(trip, files);
  const status = STATUSES.find((s) => s.key === trip.status)?.label || '';

  const ucy = r.rules === 'ucy';
  const segRows = r.perDiem.rows.map(({ seg, rate, calc, eurRate, schedule, outOfRange }) => {
    if (!rate) return `<tr><td colspan="7">${esc(seg.country || 'No destination')} – no rate selected</td></tr>`;
    const comps = calc.components.map((c) => `
      <tr class="${c.included ? '' : 'excluded'}">
        <td>${esc(c.label)}${c.cap ? ' (maximum)' : c.included ? '' : ' (not claimed)'}</td>
        <td class="n">${Math.round(c.share * 100)}%</td>
        <td class="n">${money(c.perDay)}</td>
        <td class="n">${c.days}</td>
        <td class="n">${money(c.total)}</td>
        <td class="n">${money(c.totalEur)}</td>
      </tr>`).join('');
    return `
      <tr class="seg"><th colspan="6">${esc(seg.country)} – ${esc(rate.location)}:
        ${money(rate.amount)} ${esc(rate.currency)} per day${rate.custom ? ' (entered by hand)' : ''}${seg.reductionPct ? `, reduced by ${seg.reductionPct}%` : ''};
        ${seg.nights} night(s), ${ucy ? `meals provided: ${Number(seg.provided?.lunch) || 0} lunch, ${Number(seg.provided?.dinner) || 0} dinner` : seg.breakfastIncluded ? 'breakfast included' : 'breakfast not included'};
        EUR rate ${eurRate ? eurRate.toFixed(5) : 'missing'}${seg.fx?.source && rate.iso !== 'EUR' ? ` (${esc(seg.fx.source)}${seg.fx.date ? ', ' + esc(seg.fx.date) : ''})` : ''}
        ${outOfRange ? '<br><em>Trip dates fall outside the validity of the rate schedule used.</em>' : ''}
      </th></tr>
      <tr class="head"><td>Component</td><td class="n">Share</td><td class="n">Per day</td><td class="n">Days</td><td class="n">Total (${esc(rate.iso || rate.currency)})</td><td class="n">EUR</td></tr>
      ${comps}
      <tr class="sub"><td colspan="4">${ucy ? 'Per diem claimed for this stay' : 'Meals claimed for this stay'}</td><td class="n">${money(ucy ? calc.claimed : calc.mealsClaimed)}</td><td class="n">${money(ucy ? calc.claimedEur : calc.mealsClaimedEur)}</td></tr>`;
  }).join('');

  const hx = trip.expenses?.hotel;
  const hotelSrc = r.hotel.actualState === 'entered' && hx ? ` (${money(Number(hx.amount))} ${esc(hx.currency || 'EUR')}${hx.auto ? ', from bank receipts' : ''})` : '';
  const expRows = r.expenses.map((e) => `
    <tr><td>${esc(e.category.title)}${e.exp.note ? ` – ${esc(e.exp.note)}` : ''}${e.note ? ` (${esc(e.note)})` : ''}</td>
    <td class="n">${money(Number(e.exp.amount))} ${esc(e.exp.currency || 'EUR')}</td>
    <td class="n">${money(e.eur)}</td></tr>`).join('');

  const docRows = CATEGORIES.map((c) => {
    if (trip.na?.[c.key]) return `<tr><td>${esc(c.title)}</td><td colspan="5">Not applicable</td></tr>`;
    let first = true;
    return c.slots.map((s) => {
      const list = files.filter((f) => f.category === c.key && f.slot === s.key);
      if ((isOptional(c, trip) || s.optional) && !list.length) return '';
      const item = () => { const t = first ? esc(c.title) : ''; first = false; return t; };
      if (!list.length) return `<tr><td>${item()}</td><td>${esc(s.label)}</td><td colspan="4"><strong class="miss">Missing</strong></td></tr>`;
      return list.map((f, i) => `<tr><td>${item()}</td><td>${i === 0 ? esc(s.label) : ''}</td><td>${esc(f.name)}</td>
        <td>${f.date ? fmtDate(f.date) : ''}</td><td class="n">${f.slot === 'bank' && Number(f.amount) > 0 ? `${money(Number(f.amount))} ${esc(f.currency || 'EUR')}` : ''}</td><td>${esc(f.desc || '')}</td></tr>`).join('');
    }).join('');
  }).join('');
  const unsorted = files.filter((f) => f.category === 'inbox');

  const schedNote = r.perDiem.rows.find((x) => x.schedule)?.schedule;

  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<title>Claim summary – ${esc(tripLabel(trip))}</title>
<style>
  body{font:11pt/1.45 "Barlow",system-ui,-apple-system,"Segoe UI",sans-serif;color:#1A1D21;margin:24px auto;max-width:900px;padding:0 16px}
  h1{font-size:20pt;margin:0 0 4px} h2{font-size:13pt;margin:22px 0 6px;border-bottom:2px solid #1A1D21;padding-bottom:3px}
  .meta{color:#4A525C;margin:0 0 4px}
  table{width:100%;border-collapse:collapse;font-size:10pt} td,th{padding:4px 6px;border-bottom:1px solid #D5D9DE;text-align:left;vertical-align:top}
  .n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
  tr.seg th{background:#F2F3F5;font-weight:600} tr.head td{color:#4A525C;font-size:9pt} tr.sub td{font-weight:600}
  tr.excluded td{color:#8A9099;text-decoration:line-through}
  .total td{font-weight:700;font-size:11.5pt;border-top:2px solid #1A1D21}
  .miss{color:#B3261E} dl{display:grid;grid-template-columns:max-content 1fr;gap:2px 14px;margin:0} dt{color:#4A525C}
  .foot{margin-top:24px;color:#4A525C;font-size:9pt}
  .logos{display:flex;justify-content:flex-end;align-items:center;gap:18px;margin:0 0 14px;padding-bottom:12px;border-bottom:1px solid #D5D9DE}
  .logos img{height:40px;width:auto}
  @media print{body{margin:0}}
</style></head><body>
${LOGOS.length ? `<div class="logos">${LOGOS.map((l) => `<img src="${l.src}" alt="${esc(l.alt)}">`).join('')}</div>` : ''}
<h1>${esc(tripLabel(trip))}</h1>
<p class="meta">${esc(trip.origin || '')}${trip.destCode || trip.destCity ? ' → ' + esc(trip.destCode || trip.destCity) : ''}${trip.depart ? `, ${fmtDate(trip.depart)} – ${fmtDate(trip.return)} (${tripNights(trip)} nights)` : ''}${status ? `, ${status}` : ''}</p>
<dl>
  ${trip.purpose ? `<dt>Purpose</dt><dd>${esc(trip.purpose)}</dd>` : ''}
  ${trip.project ? `<dt>Project / budget</dt><dd>${esc(trip.project)}</dd>` : ''}
  ${trip.notes ? `<dt>Notes</dt><dd>${esc(trip.notes)}</dd>` : ''}
</dl>

<h2>Per diem</h2>
<p class="meta">${esc(RULES[r.rules].label)}: ${esc(RULES[r.rules].help)}</p>
<table>${segRows || '<tr><td>No stays entered.</td></tr>'}
  ${ucy ? `<tr class="total"><td colspan="5">Overnight allowance (lump sum)</td><td class="n">${money(r.hotel.eur)} EUR</td></tr>` : ''}
  <tr class="total"><td colspan="5">Meals (per diem)</td><td class="n">${money(r.mealsEur)} EUR</td></tr>
</table>
${ucy ? '' : `
<h2>Hotel</h2>
<table>
  <tr><td>Hotel allowance (maximum): hotel share of the per diem</td><td class="n">${money(r.hotel.allowanceEur)} EUR</td></tr>
  <tr><td>Actual hotel cost${hotelSrc}</td><td class="n">${r.hotel.actualState === 'none' ? 'none' : `${money(r.hotel.actualEur)} EUR`}</td></tr>
  <tr class="total"><td>Hotel reimbursed (${esc(hotelBasisText(r.hotel))})</td><td class="n">${money(r.hotel.eur)} EUR</td></tr>
</table>`}

<h2>Other expenses</h2>
<table><tr class="head"><td>Item</td><td class="n">Amount</td><td class="n">EUR</td></tr>
  ${expRows || '<tr><td colspan="3">No other expenses entered.</td></tr>'}
  <tr class="total"><td colspan="2">Other expenses</td><td class="n">${money(r.expensesEur)} EUR</td></tr>
</table>

<h2>Total claim</h2>
<table>
  ${ucy ? `<tr><td>Overnight allowance (lump sum)</td><td class="n">${money(r.hotel.eur)} EUR</td></tr>` : ''}
  <tr><td>Meals (per diem)</td><td class="n">${money(r.mealsEur)} EUR</td></tr>
  ${ucy ? '' : `<tr><td>Hotel</td><td class="n">${money(r.hotel.eur)} EUR</td></tr>`}
  <tr><td>Other expenses</td><td class="n">${money(r.expensesEur)} EUR</td></tr>
  <tr class="total"><td>Total claim</td><td class="n">${money(r.grand)} EUR</td></tr>
</table>

<h2>Supporting documents${missing.length ? ` – ${missing.length} missing` : ' – complete'}</h2>
<table><tr class="head"><td>Item</td><td>Document</td><td>File</td><td>Date</td><td class="n">Amount</td><td>Description</td></tr>${docRows}</table>
${unsorted.length ? `<p class="miss">${unsorted.length} document${unsorted.length === 1 ? ' is' : 's are'} not sorted yet: ${unsorted.map((f) => esc(f.name)).join(', ')}.</p>` : ''}

<p class="foot">Rates: ${schedNote ? esc(schedNote.title) + ' (' + esc(schedNote.validFrom) + ' to ' + esc(schedNote.validTo) + '). ' + esc(schedNote.source || '') : 'none loaded'}.
Generated ${new Date().toLocaleString('en-GB')} by Per diem &amp; claims.</p>
</body></html>`;
}
