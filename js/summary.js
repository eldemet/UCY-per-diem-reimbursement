// Printable claim summary. Returns a complete HTML document (used for printing and inside ZIP exports).
import { computeTrip, fmtDate, tripLabel, STATUSES, tripNights } from './trip.js';
import { CATEGORIES, missingSlots } from './categories.js';
import { money } from './perdiem.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function summaryHtml(trip, files, schedules, splits) {
  const r = computeTrip(trip, schedules, splits);
  const missing = missingSlots(trip, files);
  const status = STATUSES.find((s) => s.key === trip.status)?.label || '';

  const segRows = r.perDiem.rows.map(({ seg, rate, calc, eurRate, schedule, outOfRange }) => {
    if (!rate) return `<tr><td colspan="7">${esc(seg.country || 'No destination')} – no rate selected</td></tr>`;
    const comps = calc.components.map((c) => `
      <tr class="${c.included ? '' : 'excluded'}">
        <td>${esc(c.label)}${c.included ? '' : ' (not claimed)'}</td>
        <td class="n">${Math.round(c.share * 100)}%</td>
        <td class="n">${money(c.perDay)}</td>
        <td class="n">${c.days}</td>
        <td class="n">${money(c.total)}</td>
        <td class="n">${money(c.totalEur)}</td>
      </tr>`).join('');
    return `
      <tr class="seg"><th colspan="6">${esc(seg.country)} – ${esc(rate.location)}:
        ${money(rate.amount)} ${esc(rate.currency)} per day${rate.custom ? ' (entered by hand)' : ''}${seg.reductionPct ? `, reduced by ${seg.reductionPct}%` : ''};
        ${seg.nights} night(s), ${seg.breakfastIncluded ? 'breakfast included' : 'breakfast not included'};
        EUR rate ${eurRate ? eurRate.toFixed(5) : 'missing'}${seg.fx?.source && rate.iso !== 'EUR' ? ` (${esc(seg.fx.source)}${seg.fx.date ? ', ' + esc(seg.fx.date) : ''})` : ''}
        ${outOfRange ? '<br><em>Trip dates fall outside the validity of the rate schedule used.</em>' : ''}
      </th></tr>
      <tr class="head"><td>Component</td><td class="n">Share</td><td class="n">Per day</td><td class="n">Days</td><td class="n">Total (${esc(rate.iso || rate.currency)})</td><td class="n">EUR</td></tr>
      ${comps}
      <tr class="sub"><td colspan="4">Claimed for this stay</td><td class="n">${money(calc.claimed)}</td><td class="n">${money(calc.claimedEur)}</td></tr>`;
  }).join('');

  const expRows = r.expenses.map((e) => `
    <tr><td>${esc(e.category.title)}${e.exp.note ? ` – ${esc(e.exp.note)}` : ''}</td>
    <td class="n">${money(Number(e.exp.amount))} ${esc(e.exp.currency || 'EUR')}</td>
    <td class="n">${money(e.eur)}</td></tr>`).join('');

  const docRows = CATEGORIES.map((c) => {
    if (trip.na?.[c.key]) return `<tr><td>${esc(c.title)}</td><td colspan="2">Not applicable</td></tr>`;
    return c.slots.map((s, i) => {
      const list = files.filter((f) => f.category === c.key && f.slot === s.key);
      if (c.optional && !list.length) return '';
      return `<tr><td>${i === 0 ? esc(c.title) : ''}</td><td>${esc(s.label)}</td>
        <td>${list.length ? list.map((f) => esc(f.name)).join('<br>') : '<strong class="miss">Missing</strong>'}</td></tr>`;
    }).join('');
  }).join('');

  const schedNote = r.perDiem.rows.find((x) => x.schedule)?.schedule;

  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<title>Claim summary – ${esc(tripLabel(trip))}</title>
<style>
  body{font:11pt/1.45 "Barlow",system-ui,-apple-system,"Segoe UI",sans-serif;color:#1A1D21;margin:24px auto;max-width:780px;padding:0 16px}
  h1{font-size:20pt;margin:0 0 4px} h2{font-size:13pt;margin:22px 0 6px;border-bottom:2px solid #1A1D21;padding-bottom:3px}
  .meta{color:#4A525C;margin:0 0 4px}
  table{width:100%;border-collapse:collapse;font-size:10pt} td,th{padding:4px 6px;border-bottom:1px solid #D5D9DE;text-align:left;vertical-align:top}
  .n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
  tr.seg th{background:#F2F3F5;font-weight:600} tr.head td{color:#4A525C;font-size:9pt} tr.sub td{font-weight:600}
  tr.excluded td{color:#8A9099;text-decoration:line-through}
  .total td{font-weight:700;font-size:11.5pt;border-top:2px solid #1A1D21}
  .miss{color:#B3261E} dl{display:grid;grid-template-columns:max-content 1fr;gap:2px 14px;margin:0} dt{color:#4A525C}
  .foot{margin-top:24px;color:#4A525C;font-size:9pt}
  @media print{body{margin:0}}
</style></head><body>
<h1>${esc(tripLabel(trip))}</h1>
<p class="meta">${esc(trip.origin || '')}${trip.destCode || trip.destCity ? ' → ' + esc(trip.destCode || trip.destCity) : ''}${trip.depart ? `, ${fmtDate(trip.depart)} – ${fmtDate(trip.return)} (${tripNights(trip)} nights)` : ''}${status ? `, ${status}` : ''}</p>
<dl>
  ${trip.purpose ? `<dt>Purpose</dt><dd>${esc(trip.purpose)}</dd>` : ''}
  ${trip.project ? `<dt>Project / budget</dt><dd>${esc(trip.project)}</dd>` : ''}
  ${trip.notes ? `<dt>Notes</dt><dd>${esc(trip.notes)}</dd>` : ''}
</dl>

<h2>Per diem</h2>
<table>${segRows || '<tr><td>No stays entered.</td></tr>'}
  <tr class="total"><td colspan="5">Per diem claimed</td><td class="n">${money(r.perDiemEur)} EUR</td></tr>
</table>

<h2>Expenses</h2>
<table><tr class="head"><td>Item</td><td class="n">Amount</td><td class="n">EUR</td></tr>
  ${expRows || '<tr><td colspan="3">No expense amounts entered.</td></tr>'}
  <tr class="total"><td colspan="2">Expenses</td><td class="n">${money(r.expensesEur)} EUR</td></tr>
</table>

<h2>Total claim</h2>
<table><tr class="total"><td>Per diem + expenses</td><td class="n">${money(r.grand)} EUR</td></tr></table>

<h2>Supporting documents${missing.length ? ` – ${missing.length} missing` : ' – complete'}</h2>
<table>${docRows}</table>

<p class="foot">Rates: ${schedNote ? esc(schedNote.title) + ' (' + esc(schedNote.validFrom) + ' to ' + esc(schedNote.validTo) + '). ' + esc(schedNote.source || '') : 'none loaded'}.
Generated ${new Date().toLocaleString('en-GB')} by Per diem &amp; claims.</p>
</body></html>`;
}
