import * as db from './db.js';
import { loadSchedules, findCountry, scheduleToCsv, importScheduleCsv, invalidateSchedules, scheduleFor } from './rates.js';
import { eurRate, COMMON_CURRENCIES } from './fx.js';
import { DEFAULT_SPLITS, COMPONENT_LABELS, money, nightsBetween } from './perdiem.js';
import { CATEGORIES, CAT, missingSlots, slotCount } from './categories.js';
import { newTrip, newSegment, computeTrip, computeSegments, STATUSES, tripNights, fmtDate, tripLabel, slug } from './trip.js';
import { summaryHtml } from './summary.js';
import { exportZip, readZip, storeImport, conflicts, download } from './zip.js';
import { icon } from './icons.js';

const APP_VERSION = '1.1.0';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const today = () => new Date().toISOString().slice(0, 10);
const fmtSize = (b) => b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';
const eur = (n) => (n === null || n === undefined) ? '—' : '€' + money(n);
const ACCEPT = 'application/pdf,image/*,.pdf,.jpg,.jpeg,.png,.heic,.webp';

const state = { schedules: [], splits: DEFAULT_SPLITS, highlight: new Set(), installPrompt: null };
const main = $('#main');
let objectUrls = [];
const trackUrl = (u) => { objectUrls.push(u); return u; };

// ---------------------------------------------------------------- boot
async function init() {
  try {
    state.schedules = await loadSchedules();
    state.splits = await db.getKV('splits', DEFAULT_SPLITS);
  } catch (e) {
    main.innerHTML = `<div class="page"><h1>Storage is not available</h1><p>${esc(e.message)}. Private browsing modes can block it; open the app in a normal window.</p></div>`;
    return;
  }
  window.addEventListener('hashchange', route);
  $('#importInput').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) importZipFlow(f); });
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); state.installPrompt = e; });
  registerSW();
  route();
}

function route() {
  objectUrls.forEach((u) => URL.revokeObjectURL(u));
  objectUrls = [];
  const m = (location.hash || '#/').match(/^#\/?([^/]*)\/?(.*)$/) || [];
  const path = m[1] || '', id = decodeURIComponent(m[2] || '');
  $$('.nav a').forEach((a) => a.setAttribute('aria-current', a.dataset.nav === (path || 'trips') || (path === 'trip' && a.dataset.nav === 'trips') ? 'page' : 'false'));
  window.scrollTo(0, 0);
  if (path === 'trip' && id) return renderTrip(id);
  if (path === 'calc') return renderCalc();
  if (path === 'settings') return renderSettings();
  return renderTrips();
}

// ---------------------------------------------------------------- toasts & dialogs
function toast(msg, { action, onAction, error = false, timeout = 4500 } = {}) {
  const box = $('#toasts');
  const el = document.createElement('div');
  el.className = 'toast' + (error ? ' toast-error' : '');
  el.innerHTML = `<span>${esc(msg)}</span>${action ? `<button class="btn btn-small">${esc(action)}</button>` : ''}`;
  if (action) el.querySelector('button').addEventListener('click', () => { onAction?.(); el.remove(); });
  box.appendChild(el);
  while (box.children.length > 3) box.firstElementChild.remove();
  if (timeout) setTimeout(() => el.remove(), timeout);
  return el;
}

function openDialog(html, { onAction, onClose, wide = false } = {}) {
  const dlg = document.createElement('dialog');
  dlg.className = 'dlg' + (wide ? ' dlg-wide' : '');
  dlg.innerHTML = html;
  document.body.appendChild(dlg);
  const close = (v) => { dlg.close(); };
  dlg.addEventListener('close', () => { onClose?.(); dlg.remove(); });
  dlg.addEventListener('click', async (e) => {
    if (e.target === dlg) return close();
    const b = e.target.closest('[data-act]');
    if (!b) return;
    if (b.dataset.act === 'cancel') return close();
    await onAction?.(b.dataset.act, b, close, dlg);
  });
  dlg.showModal();
  return { dlg, close };
}

/** Warning shown before anything is deleted, with export options. */
function dangerDialog({ title, body, confirmLabel, onConfirm, tripId = null }) {
  openDialog(`
    <h2>${esc(title)}</h2>
    <p>${body}</p>
    <div class="callout callout-warn">${icon('warn')}<p>Your documents are stored only in this browser. Once deleted they cannot be recovered unless you have exported them.</p></div>
    <div class="dlg-export">
      <button class="btn" data-act="export-all">${icon('zip')} Export all to ZIP</button>
      ${tripId ? `<button class="btn" data-act="export-trip">${icon('download')} Export this trip</button>` : ''}
      <span class="dlg-status" role="status"></span>
    </div>
    <div class="dlg-actions">
      <button class="btn btn-ghost" data-act="cancel">Cancel</button>
      <button class="btn btn-danger" data-act="confirm">${icon('trash')} ${esc(confirmLabel)}</button>
    </div>`, {
    onAction: async (act, btn, close, dlg) => {
      const status = $('.dlg-status', dlg);
      if (act === 'export-all' || act === 'export-trip') {
        btn.disabled = true; status.textContent = 'Preparing ZIP…';
        try {
          const name = await exportFlow(act === 'export-trip' ? [tripId] : null, { quiet: true });
          status.textContent = `Saved ${name}`;
          btn.innerHTML = `${icon('check')} Exported`;
        } catch (e) { status.textContent = 'Export failed: ' + e.message; btn.disabled = false; }
      }
      if (act === 'confirm') { close(); await onConfirm(); }
    },
  });
}

function chooseDialog(title, body, options) {
  return new Promise((resolve) => {
    let picked = null;
    openDialog(`<h2>${esc(title)}</h2><p>${body}</p>
      <div class="dlg-actions dlg-actions-wrap">
        <button class="btn btn-ghost" data-act="cancel">Cancel</button>
        ${options.map((o) => `<button class="btn ${o.primary ? 'btn-primary' : ''}" data-act="${o.key}">${esc(o.label)}</button>`).join('')}
      </div>`, {
      onAction: (act, b, close) => { picked = act; close(); },
      onClose: () => resolve(picked),
    });
  });
}

// ---------------------------------------------------------------- export / import
async function exportFlow(tripIds = null, { quiet = false } = {}) {
  const t = quiet ? null : toast('Preparing ZIP…', { timeout: 0 });
  try {
    const blob = await exportZip({ tripIds, schedules: state.schedules, splits: state.splits });
    let name;
    if (tripIds && tripIds.length === 1) {
      const trip = await db.getTrip(tripIds[0]);
      name = `claim_${trip.depart || 'undated'}_${slug(tripLabel(trip))}.zip`;
    } else name = `perdiem-claims-backup_${today()}.zip`;
    download(blob, name);
    if (!tripIds) await db.setKV('lastBackupAt', new Date().toISOString());
    t?.remove();
    if (!quiet) toast(`Exported ${name} (${fmtSize(blob.size)})`);
    return name;
  } catch (e) {
    t?.remove();
    if (!quiet) toast('Export failed: ' + e.message, { error: true });
    throw e;
  }
}

async function importZipFlow(file) {
  const t = toast(`Reading ${file.name}…`, { timeout: 0 });
  let data;
  try { data = await readZip(file); } catch (e) { t.remove(); toast('Could not read the ZIP: ' + e.message, { error: true, timeout: 8000 }); return; }
  t.remove();
  let mode = 'copy';
  const clash = await conflicts(data);
  if (clash.length) {
    mode = await chooseDialog('Some trips are already here',
      `${clash.length} of the ${data.trips.length} trips in this ZIP already exist on this device (${clash.slice(0, 3).map((c) => esc(tripLabel(c))).join(', ')}${clash.length > 3 ? '…' : ''}).`,
      [{ key: 'skip', label: 'Skip them' }, { key: 'copy', label: 'Keep both' }, { key: 'replace', label: 'Replace them', primary: true }]);
    if (!mode) return;
  }
  const res = await storeImport(data, mode);
  invalidateSchedules();
  state.schedules = await loadSchedules(true);
  state.highlight = new Set(res.tripIds);
  toast(`Imported ${res.tripsAdded} trip${res.tripsAdded === 1 ? '' : 's'} with ${res.filesAdded} document${res.filesAdded === 1 ? '' : 's'}${res.skipped ? `, skipped ${res.skipped}` : ''}.`, { timeout: 6000 });
  if (data.kind === 'folders') toast('This ZIP was not made by the app, so categories were guessed from file names. Check each trip.', { timeout: 9000 });
  if (location.hash === '' || location.hash === '#/' || location.hash === '#') renderTrips(); else location.hash = '#/';
}

// ---------------------------------------------------------------- trips list
function passHtml(trip, files, { large = false } = {}) {
  const r = computeTrip(trip, state.schedules, state.splits);
  const total = slotCount(trip);
  const missing = missingSlots(trip, files).length;
  const done = total - missing;
  const dest = trip.destCode || trip.destCity || trip.perDiem?.segments?.[0]?.location?.replace(/^(All areas|Elsewhere).*/, '') || '';
  const destIsCode = /^[A-Z]{3}$/.test(trip.destCode || '');
  const status = STATUSES.find((s) => s.key === trip.status) || STATUSES[0];
  const nights = tripNights(trip);
  const Tag = large ? 'div' : 'a';
  return `
  <${Tag} class="pass ${large ? 'pass-large' : ''} ${state.highlight.has(trip.id) ? 'pass-new' : ''}" ${large ? '' : `href="#/trip/${encodeURIComponent(trip.id)}"`}>
    <div class="pass-main">
      <div class="route">
        <span class="code">${esc(trip.origin || '—')}</span>
        ${icon('plane', 'route-plane')}
        <span class="code ${destIsCode ? '' : 'code-text'}">${esc(dest || '—')}</span>
      </div>
      <div class="pass-title">${esc(tripLabel(trip))}</div>
      <div class="pass-meta">${trip.depart ? `${fmtDate(trip.depart)} to ${fmtDate(trip.return) || '…'}${nights ? `, ${nights} night${nights === 1 ? '' : 's'}` : ''}` : 'Dates not set'}</div>
    </div>
    <div class="pass-stub">
      <span class="status status-${status.key}">${esc(status.label)}</span>
      <div class="stub-docs ${missing ? '' : 'is-done'}">${missing ? `<b>${done}</b> of ${total} documents` : `${icon('check')} Documents complete`}</div>
      <div class="stub-amount"><span>Claim</span><b>${eur(r.grand ?? r.perDiemEur)}</b></div>
    </div>
  </${Tag}>`;
}

async function renderTrips() {
  const trips = (await db.getTrips()).sort((a, b) => (b.depart || b.createdAt).localeCompare(a.depart || a.createdAt));
  const files = await db.getAllFiles();
  const byTrip = new Map();
  files.forEach(({ blob, ...m }) => { if (!byTrip.has(m.tripId)) byTrip.set(m.tripId, []); byTrip.get(m.tripId).push(m); });
  const last = await db.getKV('lastBackupAt');
  const stale = files.length && (!last || Date.now() - Date.parse(last) > 30 * 864e5);

  main.innerHTML = `
  <div class="page">
    <div class="page-head">
      <h1>Trips</h1>
      <div class="page-actions">
        <button class="btn btn-primary" id="newTrip">${icon('plus')} New trip</button>
        <button class="btn" id="importBtn">${icon('upload')} Import ZIP</button>
        ${trips.length ? `<button class="btn" id="exportBtn">${icon('zip')} Export all</button>` : ''}
      </div>
    </div>
    ${stale ? `<div class="callout callout-warn">${icon('warn')}<p>Your documents live only in this browser. ${last ? `Last export: ${fmtDate(last.slice(0, 10))}.` : 'They have never been exported.'} Export a ZIP from time to time as a backup.</p><button class="btn btn-small" id="bannerExport">Export all</button></div>` : ''}
    ${trips.length ? `<div class="pass-list">${trips.map((t) => passHtml(t, byTrip.get(t.id) || [])).join('')}</div>` : `
      <div class="empty">
        ${icon('boarding', 'empty-ico')}
        <h2>No trips yet</h2>
        <p>Create a trip to work out the per diem and collect tickets, boarding passes and receipts in one place. Already have earlier claims in a ZIP? Import it and they appear here.</p>
        <div class="page-actions"><button class="btn btn-primary" data-new>${icon('plus')} New trip</button><button class="btn" data-import>${icon('upload')} Import ZIP</button></div>
      </div>`}
  </div>`;
  state.highlight = new Set();
  const create = async () => {
    const t = newTrip();
    t.perDiem.segments[0].nightsAuto = true;
    await db.putTrip(t);
    location.hash = `#/trip/${t.id}`;
  };
  $('#newTrip')?.addEventListener('click', create);
  $('[data-new]')?.addEventListener('click', create);
  $('#importBtn')?.addEventListener('click', () => $('#importInput').click());
  $('[data-import]')?.addEventListener('click', () => $('#importInput').click());
  $('#exportBtn')?.addEventListener('click', () => exportFlow());
  $('#bannerExport')?.addEventListener('click', async () => { await exportFlow(); renderTrips(); });
}

// ---------------------------------------------------------------- per diem editor (shared)
function countryOptions(schedule, selected) {
  const list = schedule?.countries || [];
  return `<option value="">Choose country…</option>` + list.map((c) =>
    `<option ${c.country === selected ? 'selected' : ''}>${esc(c.country)}</option>`).join('');
}

/**
 * Mounts the per diem editor.
 * ctx: { segments, date(): iso, defaultNights(): n, onChange({structural}) }
 */
function mountSegments(container, ctx) {
  const splits = () => state.splits;

  function segCard(seg, i, row) {
    const { schedule, outOfRange, rate, calc, eurRate } = row;
    const country = findCountry(schedule, seg.country);
    const locs = country?.locations || [];
    const iso = rate?.iso || country?.iso || '';
    const curName = rate?.currency || country?.currency || '';
    const showFx = rate && iso !== 'EUR';
    return `
    <div class="seg" data-seg="${seg.id}">
      <div class="seg-head">
        <h3>${ctx.segments.length > 1 ? `Stay ${i + 1}` : 'Stay'}</h3>
        ${ctx.segments.length > 1 ? `<button class="btn btn-ghost btn-small" data-act="remove-seg">${icon('trash')} Remove stay</button>` : ''}
      </div>
      <div class="grid grid-4">
        <label class="field"><span>Country</span><select data-k="country">${countryOptions(schedule, seg.country)}</select></label>
        <label class="field"><span>City / area</span><select data-k="location" ${locs.length ? '' : 'disabled'}>
          ${locs.length > 1 && !locs.some((l) => l.name === seg.location) ? `<option value="" selected>${seg.location ? `Choose again (was ${esc(seg.location)})` : 'Choose city / area…'}</option>` : ''}
          ${locs.map((l) => `<option ${l.name === seg.location ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select></label>
        <label class="field"><span>Nights</span><input type="number" inputmode="numeric" min="0" step="1" data-k="nights" value="${esc(seg.nights)}"></label>
        <label class="field"><span>Reduction %</span><input type="number" inputmode="decimal" min="0" max="100" step="1" data-k="reductionPct" value="${esc(seg.reductionPct || 0)}"></label>
      </div>
      <fieldset class="seg-toggle">
        <legend>Hotel booking</legend>
        <label><input type="radio" name="bf-${seg.id}" value="1" data-k="breakfast" ${seg.breakfastIncluded ? 'checked' : ''}> Includes breakfast</label>
        <label><input type="radio" name="bf-${seg.id}" value="0" data-k="breakfast" ${seg.breakfastIncluded ? '' : 'checked'}> Without breakfast</label>
      </fieldset>
      ${rate ? `
      <div class="seg-rate">
        <p>Daily rate <b data-cell="rate">${money(rate.amount)} ${esc(curName)}</b>
          <span class="tag ${rate.custom ? '' : 'hidden'}" data-cell="customTag">entered by hand</span><span class="muted ${rate.custom ? 'hidden' : ''}" data-cell="schedNote">from ${esc(schedule?.source?.replace(/\s*\(.*\)$/, '') || schedule?.title || 'schedule')}, valid ${fmtDate(schedule?.validFrom)} to ${fmtDate(schedule?.validTo)}</span></p>
        <details class="override" ${seg.customRate ? 'open' : ''}>
          <summary>Use a different daily rate</summary>
          <label class="field field-inline"><span>Daily rate in ${esc(iso || curName)}</span><input type="number" inputmode="decimal" min="0" step="0.01" data-k="customRate" value="${esc(seg.customRate ?? '')}" placeholder="${esc(country?.locations.find((l) => l.name === seg.location)?.amount ?? '')}"></label>
        </details>
      </div>
      ${outOfRange ? `<div class="callout callout-warn">${icon('warn')}<p>These rates are valid ${fmtDate(schedule.validFrom)} to ${fmtDate(schedule.validTo)}, and this trip is outside that period. Import the current schedule in Settings, or enter the daily rate by hand.</p></div>` : ''}
      ${showFx ? `
      <div class="seg-fx">
        <label class="field field-inline"><span>EUR per 1 ${esc(iso)}</span><input type="number" inputmode="decimal" min="0" step="0.00001" data-k="fx" value="${seg.fx?.rate ? Number(seg.fx.rate).toFixed(5) : ''}"></label>
        <button class="btn btn-small" data-act="fx">Get rate${ctx.date() ? ` for ${fmtDate(ctx.date() > today() ? today() : ctx.date())}` : ''}</button>
        <span class="muted" data-cell="fxsrc">${seg.fx ? esc(seg.fx.manual ? 'Entered by hand' : `${seg.fx.source}, ${seg.fx.date}`) : 'No rate yet'}</span>
      </div>` : ''}
      <div class="table-wrap">
      <table class="calc">
        <thead><tr><th>Claim</th><th class="n">Share</th><th class="n">Per day</th><th class="n">Days</th><th class="n"><span class="hide-sm">Total </span>${esc(iso)}</th><th class="n">EUR</th></tr></thead>
        <tbody>${calc.components.map((c) => `
          <tr data-comp="${c.key}" class="${c.included ? '' : 'is-excluded'}">
            <td><label class="claim"><input type="checkbox" data-k="claim" data-c="${c.key}" ${c.included ? 'checked' : ''}> ${esc(c.label)}</label></td>
            <td class="n">${Math.round(c.share * 100)}%</td>
            <td class="n" data-cell="perDay">${money(c.perDay)}</td>
            <td class="n"><input class="days" type="number" inputmode="numeric" min="0" step="1" data-k="days" data-c="${c.key}" value="${c.days}" aria-label="${esc(c.label)} days"></td>
            <td class="n" data-cell="total">${money(c.total)}</td>
            <td class="n" data-cell="eur">${money(c.totalEur)}</td>
          </tr>`).join('')}
        </tbody>
        <tfoot><tr><td>To claim</td><td></td><td></td><td></td><td class="n" data-cell="claimed">${money(calc.claimed)}</td><td class="n" data-cell="claimedEur">${money(calc.claimedEur)}</td></tr></tfoot>
      </table>
      </div>` : `<p class="muted seg-empty">Choose a country and city to see the daily rate.</p>`}
    </div>`;
  }

  function compute() { return computeSegments(ctx.segments, state.schedules, ctx.date(), splits()); }

  function totalsHtml(res) {
    const t = res.totals;
    const missingFx = res.rows.some((r) => r.rate && !r.eurRate);
    return `<div class="seg-total">
      <div><span>Per diem to claim</span><b>${eur(t.claimedEur)}</b></div>
      <div class="muted">Hotel share ${eur(t.hotelEur)}, meals ${eur(t.mealsEur)}, full allowance ${eur(t.totalEur)}</div>
      ${missingFx ? '<div class="muted">Add the EUR rate for every stay to see the total in euro.</div>' : ''}
    </div>`;
  }

  function render() {
    const res = compute();
    container.innerHTML = res.rows.map((row, i) => segCard(row.seg, i, row)).join('') +
      `<div class="seg-foot"><button class="btn" data-act="add-seg">${icon('plus')} Add another stay</button></div>` +
      `<div data-cell="totals">${totalsHtml(res)}</div>`;
  }

  function updateNumbers() {
    const res = compute();
    res.rows.forEach(({ seg, calc, rate }) => {
      const card = container.querySelector(`[data-seg="${seg.id}"]`);
      if (!card || !rate) return;
      calc.components.forEach((c) => {
        const tr = card.querySelector(`tr[data-comp="${c.key}"]`);
        if (!tr) return;
        tr.querySelector('[data-cell="perDay"]').textContent = money(c.perDay);
        tr.querySelector('[data-cell="total"]').textContent = money(c.total);
        tr.querySelector('[data-cell="eur"]').textContent = money(c.totalEur);
        tr.classList.toggle('is-excluded', !c.included);
        const d = tr.querySelector('input.days');
        if (d !== document.activeElement) d.value = c.days;
      });
      card.querySelector('[data-cell="claimed"]').textContent = money(calc.claimed);
      card.querySelector('[data-cell="claimedEur"]').textContent = money(calc.claimedEur);
      const rc = card.querySelector('[data-cell="rate"]');
      if (rc) rc.textContent = `${money(rate.amount)} ${rate.currency}`;
      card.querySelector('[data-cell="customTag"]')?.classList.toggle('hidden', !rate.custom);
      card.querySelector('[data-cell="schedNote"]')?.classList.toggle('hidden', !!rate.custom);
    });
    container.querySelector('[data-cell="totals"]').innerHTML = totalsHtml(res);
  }

  async function fetchFx(seg, { silent = false } = {}) {
    const row = compute().rows.find((r) => r.seg.id === seg.id);
    const iso = row?.rate?.iso;
    if (!iso || iso === 'EUR') return;
    const card = container.querySelector(`[data-seg="${seg.id}"]`);
    const src = card?.querySelector('[data-cell="fxsrc"]');
    if (src) src.textContent = 'Fetching…';
    try {
      const r = await eurRate(iso, ctx.date());
      seg.fx = { rate: r.rate, source: r.source, date: r.date, manual: false };
      const input = card?.querySelector('[data-k="fx"]');
      if (input) input.value = r.rate.toFixed(5);
      if (src) src.textContent = `${r.source}, ${r.date}`;
      updateNumbers();
      ctx.onChange({});
    } catch (e) {
      if (src) src.textContent = navigator.onLine ? e.message : 'Offline: enter the rate by hand.';
      if (!silent) toast(e.message, { error: true });
    }
  }

  const segOf = (el) => ctx.segments.find((s) => s.id === el.closest('[data-seg]')?.dataset.seg);

  container.addEventListener('input', (e) => {
    const el = e.target, k = el.dataset.k, seg = segOf(el);
    if (!seg || !k) return;
    if (k === 'nights') { seg.nights = Math.max(0, parseInt(el.value, 10) || 0); seg.nightsAuto = false; }
    else if (k === 'reductionPct') seg.reductionPct = Math.min(100, Math.max(0, Number(el.value) || 0));
    else if (k === 'customRate') seg.customRate = el.value === '' ? null : Number(el.value);
    else if (k === 'fx') {
      const v = Number(el.value);
      seg.fx = v > 0 ? { rate: v, source: 'Entered by hand', date: today(), manual: true } : null;
      const src = el.closest('.seg-fx')?.querySelector('[data-cell="fxsrc"]');
      if (src) src.textContent = v > 0 ? 'Entered by hand' : 'No rate yet';
    } else if (k === 'days') {
      const v = el.value === '' ? null : Math.max(0, parseInt(el.value, 10) || 0);
      seg.days = { ...(seg.days || {}) };
      if (v === null || v === Number(seg.nights)) delete seg.days[el.dataset.c]; else seg.days[el.dataset.c] = v;
    } else return;
    updateNumbers();
    ctx.onChange({});
  });

  container.addEventListener('change', (e) => {
    const el = e.target, k = el.dataset.k, seg = segOf(el);
    if (!seg || !k) return;
    if (k === 'country') {
      seg.country = el.value;
      const { schedule } = scheduleFor(state.schedules, ctx.date());
      const c = findCountry(schedule, seg.country);
      seg.location = c?.locations[0]?.name || '';
      seg.customRate = null;
      seg.fx = null;
      render(); ctx.onChange({ structural: true });
      fetchFx(seg, { silent: true });
    } else if (k === 'location') {
      seg.location = el.value;
      render(); ctx.onChange({ structural: true });
    } else if (k === 'breakfast') {
      seg.breakfastIncluded = el.value === '1';
      render(); ctx.onChange({});
    } else if (k === 'claim') {
      seg.exclude = { ...(seg.exclude || {}) };
      if (el.checked) delete seg.exclude[el.dataset.c]; else seg.exclude[el.dataset.c] = true;
      updateNumbers(); ctx.onChange({});
    }
  });

  container.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    if (b.dataset.act === 'add-seg') {
      const prev = ctx.segments[ctx.segments.length - 1];
      ctx.segments.push(newSegment({ breakfastIncluded: prev?.breakfastIncluded ?? true, nights: 0 }));
      ctx.segments.forEach((s) => { s.nightsAuto = false; });
      render(); ctx.onChange({ structural: true });
      container.querySelector(`[data-seg="${ctx.segments.at(-1).id}"] select`)?.focus();
    } else if (b.dataset.act === 'remove-seg') {
      const seg = segOf(b);
      ctx.segments.splice(ctx.segments.indexOf(seg), 1);
      render(); ctx.onChange({ structural: true });
    } else if (b.dataset.act === 'fx') {
      fetchFx(segOf(b));
    }
  });

  render();
  // Fill in missing exchange rates quietly
  ctx.segments.forEach((s) => { if (!s.fx && s.country) fetchFx(s, { silent: true }); });
  return { render, updateNumbers, refetchFx: () => ctx.segments.forEach((s) => { if (!s.fx?.manual) fetchFx(s, { silent: true }); }) };
}

// ---------------------------------------------------------------- trip screen
async function renderTrip(id) {
  const trip = await db.getTrip(id);
  if (!trip) {
    main.innerHTML = `<div class="page"><h1>Trip not found</h1><p>It may have been deleted. <a href="#/">Back to trips</a></p></div>`;
    return;
  }
  trip.perDiem ||= { segments: [newSegment()] };
  trip.expenses ||= {}; trip.na ||= {};
  let files = await db.getFileMeta(trip.id);

  main.innerHTML = `
  <div class="page">
    <a class="back" href="#/">← All trips</a>
    <div id="tripHead"></div>
    <p class="save-state" id="saveState" role="status" aria-live="polite"></p>

    <section class="block" aria-labelledby="h-details">
      <h2 id="h-details">Trip details</h2>
      <div class="grid grid-2">
        <label class="field span-2"><span>Trip name</span><input data-f="title" value="${esc(trip.title)}" placeholder="e.g. WDSA steering meeting, Brussels"></label>
        <label class="field span-2"><span>Purpose / meeting</span><input data-f="purpose" value="${esc(trip.purpose)}" placeholder="What the trip is for"></label>
        <label class="field"><span>Departure date</span><input type="date" data-f="depart" value="${esc(trip.depart)}"></label>
        <label class="field"><span>Return date</span><input type="date" data-f="return" value="${esc(trip.return)}" min="${esc(trip.depart)}"></label>
        <label class="field"><span>From airport</span><input data-f="origin" value="${esc(trip.origin)}" list="airports" maxlength="12" autocapitalize="characters"></label>
        <label class="field"><span>Destination airport</span><input data-f="destCode" value="${esc(trip.destCode)}" maxlength="3" placeholder="e.g. BRU" autocapitalize="characters"></label>
        <label class="field"><span>Destination city</span><input data-f="destCity" value="${esc(trip.destCity)}" placeholder="e.g. Brussels"></label>
        <label class="field"><span>Project / budget code</span><input data-f="project" value="${esc(trip.project)}"></label>
        <label class="field"><span>Status</span><select data-f="status">${STATUSES.map((s) => `<option value="${s.key}" ${trip.status === s.key ? 'selected' : ''}>${s.label}</option>`).join('')}</select></label>
        <label class="field span-2"><span>Notes</span><textarea data-f="notes" rows="2">${esc(trip.notes)}</textarea></label>
      </div>
      <datalist id="airports"><option value="LCA">Larnaca</option><option value="PFO">Paphos</option></datalist>
    </section>

    <section class="block" aria-labelledby="h-pd">
      <h2 id="h-pd">Per diem</h2>
      <div id="segs"></div>
    </section>

    <section class="block" aria-labelledby="h-docs">
      <h2 id="h-docs">Expenses and documents</h2>
      <p class="muted">Add PDFs or photos to each item. Tick “Not needed” for anything that does not apply to this trip.</p>
      <div id="docs"></div>
    </section>

    <section class="block" aria-labelledby="h-sum">
      <h2 id="h-sum">Claim total</h2>
      <div id="totals"></div>
      <div class="page-actions">
        <button class="btn btn-primary" id="printBtn">${icon('print')} Print summary</button>
        <button class="btn" id="exportTrip">${icon('zip')} Export trip as ZIP</button>
        <button class="btn btn-danger-outline" id="deleteTrip">${icon('trash')} Delete trip</button>
      </div>
    </section>
  </div>`;

  const saveState = $('#saveState');
  const persist = debounce(async () => {
    try { await db.putTrip(trip); saveState.textContent = 'Saved on this device'; }
    catch (e) { saveState.textContent = 'Not saved: ' + e.message; }
  }, 350);
  const changed = () => { saveState.textContent = 'Saving…'; persist(); refresh(); };

  function refresh() {
    $('#tripHead').innerHTML = passHtml(trip, files, { large: true });
    renderTotals();
  }

  function renderTotals() {
    const r = computeTrip(trip, state.schedules, state.splits);
    const miss = missingSlots(trip, files);
    $('#totals').innerHTML = `
      <table class="totals">
        <tr><td>Per diem</td><td class="n">${eur(r.perDiemEur)}</td></tr>
        ${r.expenses.map((e) => `<tr class="sub"><td>${esc(e.category.title)}</td><td class="n">${eur(e.eur)}</td></tr>`).join('')}
        <tr><td>Expenses</td><td class="n">${eur(r.expensesEur)}</td></tr>
        <tr class="grand"><td>Total claim</td><td class="n">${eur(r.grand)}</td></tr>
      </table>
      ${miss.length ? `<div class="callout">${icon('file')}<div><p><b>${miss.length} document${miss.length === 1 ? '' : 's'} still missing</b></p><ul class="miss-list">${miss.map((m) => `<li>${esc(m.category.title)}: ${esc(m.slot.label)}</li>`).join('')}</ul></div></div>`
        : `<div class="callout callout-ok">${icon('check')}<p>All documents are in.</p></div>`}`;
  }

  // details form
  main.querySelector('.block').addEventListener('input', (e) => {
    const f = e.target.dataset.f;
    if (!f) return;
    let v = e.target.value;
    if (f === 'origin' || f === 'destCode') { v = v.toUpperCase(); e.target.value = v; }
    trip[f] = v;
    if (f === 'depart' || f === 'return') {
      $('[data-f="return"]').min = trip.depart || '';
      const segs = trip.perDiem.segments;
      if (segs.length === 1 && segs[0].nightsAuto !== false) segs[0].nights = tripNights(trip);
      editor.render();
      if (f === 'depart') editor.refetchFx();
    }
    changed();
  });

  // per diem
  const editor = mountSegments($('#segs'), {
    segments: trip.perDiem.segments,
    date: () => trip.depart,
    onChange: ({ structural }) => {
      const s0 = trip.perDiem.segments[0];
      if (structural && s0?.location && !trip.destCity && !/^(All areas|Elsewhere)/.test(s0.location)) {
        trip.destCity = s0.location.replace(/\s*\(.*\)$/, '');
        $('[data-f="destCity"]').value = trip.destCity;
      }
      changed();
    },
  });

  // documents
  const docs = $('#docs');
  function fileItem(f) {
    const isImg = (f.type || '').startsWith('image/') && !/hei[cf]/.test(f.type);
    const options = CATEGORIES.flatMap((c) => c.slots.map((s) => `<option value="${c.key}:${s.key}" ${c.key === f.category && s.key === f.slot ? 'selected' : ''}>${esc(c.title)}: ${esc(s.label)}</option>`)).join('');
    return `<li class="file ${f.guessed ? 'is-guessed' : ''}" data-file="${f.id}">
      <button class="file-thumb" data-act="view" aria-label="View ${esc(f.name)}">${isImg ? `<img data-thumb="${f.id}" alt="">` : icon('file')}<span class="ext">${esc((f.name.split('.').pop() || '').slice(0, 4))}</span></button>
      <div class="file-info"><span class="file-name">${esc(f.name)}</span><span class="muted">${fmtSize(f.size || 0)}${f.guessed ? ', category guessed' : ''}</span></div>
      <div class="file-actions">
        <label class="move" title="Move to another item">${icon('move')}<span class="sr">Move to</span><select data-act-change="move">${options}</select></label>
        <button class="btn-icon" data-act="view" title="View">${icon('eye')}<span class="sr">View</span></button>
        <button class="btn-icon" data-act="remove-file" title="Remove">${icon('trash')}<span class="sr">Remove</span></button>
      </div>
    </li>`;
  }

  function renderDocs() {
    docs.innerHTML = CATEGORIES.map((c) => {
      const na = !!trip.na[c.key];
      const exp = trip.expenses[c.key] || {};
      const catFiles = files.filter((f) => f.category === c.key);
      const missing = na ? 0 : c.slots.filter((s) => !catFiles.some((f) => f.slot === s.key)).length;
      const stateTxt = na ? 'Not needed' : c.optional ? (catFiles.length ? `${catFiles.length} file${catFiles.length === 1 ? '' : 's'}` : 'Optional')
        : missing ? `${missing} missing` : 'Complete';
      const cur = exp.currency || 'EUR';
      return `
      <div class="cat ${na ? 'is-na' : ''} ${c.optional ? 'is-optional' : ''} ${!na && !c.optional && !missing ? 'is-done' : ''}" data-cat="${c.key}">
        <div class="cat-head">
          <span class="cat-ico">${icon(c.icon)}</span>
          <div class="cat-title"><h3>${esc(c.title)}</h3><p class="muted">${esc(c.hint)}</p></div>
          <span class="cat-state">${!na && !c.optional && !missing ? icon('check') : ''}${esc(stateTxt)}</span>
          ${c.optional ? '' : `<label class="na"><input type="checkbox" data-na ${na ? 'checked' : ''}> Not needed</label>`}
        </div>
        ${na ? '' : `<div class="cat-body">
          ${c.expense ? `
          <div class="exp">
            <label class="field"><span>Amount paid</span><input type="number" inputmode="decimal" min="0" step="0.01" data-exp="amount" value="${esc(exp.amount ?? '')}"></label>
            <label class="field"><span>Currency</span><select data-exp="currency">${[...new Set([cur, ...COMMON_CURRENCIES])].map((x) => `<option ${x === cur ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
            <label class="field ${cur === 'EUR' ? 'hidden' : ''}" data-fxwrap><span>EUR per 1 ${esc(cur)}</span><input type="number" inputmode="decimal" min="0" step="0.00001" data-exp="eurRate" value="${exp.eurRate ? Number(exp.eurRate).toFixed(5) : ''}"></label>
            <label class="field exp-note"><span>Note</span><input data-exp="note" value="${esc(exp.note ?? '')}" placeholder="optional"></label>
          </div>` : ''}
          ${c.slots.map((s) => {
            const list = catFiles.filter((f) => f.slot === s.key);
            return `<div class="slot ${list.length ? 'has-files' : ''}" data-slot="${s.key}">
              <div class="slot-head">
                <h4>${esc(s.label)}</h4>
                <label class="btn btn-small btn-add">${icon('upload')} Add<input type="file" multiple accept="${ACCEPT}" data-upload class="sr"></label>
              </div>
              ${list.length ? `<ul class="files">${list.map(fileItem).join('')}</ul>` : `<p class="drop-hint">Drop PDFs or photos here, or use Add.</p>`}
            </div>`;
          }).join('')}
        </div>`}
      </div>`;
    }).join('');
    loadThumbs();
  }

  async function loadThumbs() {
    for (const img of $$('img[data-thumb]', docs)) {
      const f = await db.getFile(img.dataset.thumb);
      if (f?.blob) img.src = trackUrl(URL.createObjectURL(f.blob));
    }
  }

  async function addFiles(fileList, category, slot) {
    const list = [...fileList];
    if (!list.length) return;
    await db.requestPersistence();
    for (const file of list) {
      const blob = new Blob([await file.arrayBuffer()], { type: file.type || 'application/octet-stream' });
      const rec = { id: db.uid(), tripId: trip.id, category, slot, name: file.name, type: blob.type, size: blob.size, addedAt: new Date().toISOString(), blob };
      await db.putFile(rec);
      const { blob: _b, ...meta } = rec;
      files.push(meta);
    }
    trip.updatedAt = new Date().toISOString();
    await db.putTrip(trip);
    renderDocs(); refresh();
    toast(`Added ${list.length} file${list.length === 1 ? '' : 's'} to ${CAT[category].title}`);
  }

  docs.addEventListener('change', async (e) => {
    const el = e.target;
    const catEl = el.closest('[data-cat]');
    if (!catEl) return;
    const ck = catEl.dataset.cat;
    if (el.matches('[data-upload]')) {
      await addFiles(el.files, ck, el.closest('[data-slot]').dataset.slot);
      el.value = '';
    } else if (el.matches('[data-na]')) {
      trip.na[ck] = el.checked;
      if (!el.checked) delete trip.na[ck];
      renderDocs(); changed();
    } else if (el.matches('[data-exp="currency"]')) {
      const exp = (trip.expenses[ck] ||= {});
      exp.currency = el.value;
      exp.eurRate = el.value === 'EUR' ? null : exp.eurRate;
      const wrap = catEl.querySelector('[data-fxwrap]');
      wrap.classList.toggle('hidden', el.value === 'EUR');
      wrap.querySelector('span').textContent = `EUR per 1 ${el.value}`;
      if (el.value !== 'EUR') {
        try {
          const r = await eurRate(el.value, trip.depart);
          exp.eurRate = r.rate;
          wrap.querySelector('input').value = r.rate.toFixed(5);
        } catch { toast(`No exchange rate for ${el.value}. Enter it by hand.`, { error: true }); }
      }
      changed();
    } else if (el.matches('[data-act-change="move"]')) {
      const [category, slot] = el.value.split(':');
      const id = el.closest('[data-file]').dataset.file;
      const rec = await db.getFile(id);
      Object.assign(rec, { category, slot, guessed: false });
      await db.putFile(rec);
      Object.assign(files.find((f) => f.id === id), { category, slot, guessed: false });
      renderDocs(); refresh();
      toast(`Moved to ${CAT[category].title}`);
    }
  });

  docs.addEventListener('input', (e) => {
    const el = e.target;
    if (!el.dataset.exp || el.dataset.exp === 'currency') return;
    const ck = el.closest('[data-cat]').dataset.cat;
    const exp = (trip.expenses[ck] ||= { currency: 'EUR' });
    exp[el.dataset.exp] = el.dataset.exp === 'note' ? el.value : (el.value === '' ? '' : Number(el.value));
    changed();
  });

  docs.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const id = b.closest('[data-file]')?.dataset.file;
    if (b.dataset.act === 'view') viewFile(id);
    if (b.dataset.act === 'remove-file') {
      const f = files.find((x) => x.id === id);
      dangerDialog({
        title: `Remove ${f.name}?`,
        body: `This deletes the file from ${esc(CAT[f.category]?.title || '')} on this device.`,
        confirmLabel: 'Remove file',
        tripId: trip.id,
        onConfirm: async () => {
          await db.deleteFile(id);
          files = files.filter((x) => x.id !== id);
          renderDocs(); refresh();
          toast(`Removed ${f.name}`);
        },
      });
    }
  });

  // drag & drop onto a slot
  docs.addEventListener('dragover', (e) => {
    const slot = e.target.closest('.slot');
    if (!slot) return;
    e.preventDefault();
    $$('.slot.is-over', docs).forEach((s) => s !== slot && s.classList.remove('is-over'));
    slot.classList.add('is-over');
  });
  docs.addEventListener('dragleave', (e) => { const s = e.target.closest('.slot'); if (s && !s.contains(e.relatedTarget)) s.classList.remove('is-over'); });
  docs.addEventListener('drop', (e) => {
    const slot = e.target.closest('.slot');
    if (!slot) return;
    e.preventDefault();
    slot.classList.remove('is-over');
    addFiles(e.dataTransfer.files, slot.closest('[data-cat]').dataset.cat, slot.dataset.slot);
  });

  $('#printBtn').addEventListener('click', async () => {
    const all = await db.getFileMeta(trip.id);
    printHtml(summaryHtml(trip, all, state.schedules, state.splits));
  });
  $('#exportTrip').addEventListener('click', () => exportFlow([trip.id]));
  $('#deleteTrip').addEventListener('click', () => {
    const size = files.reduce((s, f) => s + (f.size || 0), 0);
    dangerDialog({
      title: `Delete “${tripLabel(trip)}”?`,
      body: `This removes the trip, its per diem and ${files.length} document${files.length === 1 ? '' : 's'} (${fmtSize(size)}) from this device.`,
      confirmLabel: 'Delete trip',
      tripId: trip.id,
      onConfirm: async () => {
        await db.deleteTrip(trip.id);
        toast(`Deleted ${tripLabel(trip)}`);
        location.hash = '#/';
      },
    });
  });

  renderDocs();
  refresh();
}

async function viewFile(id) {
  const f = await db.getFile(id);
  if (!f) return;
  const url = URL.createObjectURL(f.blob);
  const isImg = f.type.startsWith('image/');
  const isPdf = f.type === 'application/pdf';
  openDialog(`
    <div class="viewer-head"><h2>${esc(f.name)}</h2><button class="btn-icon" data-act="cancel" title="Close">${icon('close')}<span class="sr">Close</span></button></div>
    <div class="viewer-body">${isImg ? `<img src="${url}" alt="${esc(f.name)}">` : isPdf ? `<iframe src="${url}" title="${esc(f.name)}"></iframe>` : `<p>This file type cannot be previewed.</p>`}</div>
    <div class="dlg-actions">
      <a class="btn" href="${url}" target="_blank" rel="noopener">${icon('eye')} Open in new tab</a>
      <a class="btn" href="${url}" download="${esc(f.name)}">${icon('download')} Download</a>
    </div>`, { wide: true, onClose: () => setTimeout(() => URL.revokeObjectURL(url), 60000) });
}

function printHtml(html) {
  const frame = document.createElement('iframe');
  frame.className = 'print-frame';
  frame.setAttribute('aria-hidden', 'true');
  document.body.appendChild(frame);
  frame.onload = () => {
    try { frame.contentWindow.focus(); frame.contentWindow.print(); }
    catch { const w = window.open(); w?.document.write(html); }
    setTimeout(() => frame.remove(), 60000);
  };
  frame.srcdoc = html;
}

// ---------------------------------------------------------------- calculator
async function renderCalc() {
  const st = await db.getKV('calc', null) || { depart: '', return: '', segments: [newSegment({ nightsAuto: true })] };
  main.innerHTML = `
  <div class="page">
    <div class="page-head"><h1>Per diem calculator</h1></div>
    <p class="lede">Daily rate × (1 − reduction) × share × days. The shares follow your spreadsheet: with breakfast, hotel 60%, lunch 20%, dinner 20%; without breakfast, hotel 50%, breakfast 10%, lunch 20%, dinner 20%. You can change them in Settings.</p>
    <section class="block">
      <div class="grid grid-2">
        <label class="field"><span>Departure date</span><input type="date" data-c="depart" value="${esc(st.depart)}"></label>
        <label class="field"><span>Return date</span><input type="date" data-c="return" value="${esc(st.return)}"></label>
      </div>
      <p class="muted">The dates pick the rate schedule and the exchange-rate date, and set the number of nights.</p>
    </section>
    <section class="block"><div id="segs"></div></section>
    <div class="page-actions">
      <button class="btn btn-primary" id="saveAsTrip">${icon('plus')} Save as a new trip</button>
      <button class="btn btn-ghost" id="resetCalc">Clear calculator</button>
    </div>
  </div>`;
  const persist = debounce(() => db.setKV('calc', st), 300);
  const editor = mountSegments($('#segs'), { segments: st.segments, date: () => st.depart, onChange: () => persist() });
  main.querySelector('.block').addEventListener('input', (e) => {
    const k = e.target.dataset.c; if (!k) return;
    st[k] = e.target.value;
    if (st.segments.length === 1 && st.segments[0].nightsAuto !== false) st.segments[0].nights = nightsBetween(st.depart, st.return);
    editor.render(); if (k === 'depart') editor.refetchFx();
    persist();
  });
  $('#saveAsTrip').addEventListener('click', async () => {
    const t = newTrip({ depart: st.depart, return: st.return, perDiem: { segments: structuredClone(st.segments) } });
    const s0 = st.segments[0];
    if (s0?.location && !/^(All areas|Elsewhere)/.test(s0.location)) t.destCity = s0.location.replace(/\s*\(.*\)$/, '');
    t.title = [t.destCity || s0?.country, st.depart?.slice(0, 7)].filter(Boolean).join(' ');
    await db.putTrip(t);
    location.hash = `#/trip/${t.id}`;
  });
  $('#resetCalc').addEventListener('click', async () => { await db.setKV('calc', null); renderCalc(); });
}

// ---------------------------------------------------------------- settings
async function renderSettings() {
  const info = await db.storageInfo();
  const trips = await db.getTrips();
  const sp = state.splits;
  const pct = (v) => Math.round(v * 1000) / 10;
  main.innerHTML = `
  <div class="page">
    <div class="page-head"><h1>Settings</h1></div>

    <section class="block" aria-labelledby="h-sched">
      <h2 id="h-sched">Rate schedules</h2>
      <p class="muted">The app picks the schedule whose validity covers the trip's departure date. If none does, it uses the newest one and shows a warning.</p>
      <ul class="sched-list">${state.schedules.map((s) => `
        <li>
          <div><b>${esc(s.title)}</b><br><span class="muted">Valid ${fmtDate(s.validFrom)} to ${fmtDate(s.validTo)}, ${s.countries.length} countries${s.bundled ? ', included with the app' : ', imported'}</span>
          ${s.source ? `<br><span class="muted">${esc(s.source)}${s.url ? `, <a href="${esc(s.url)}" target="_blank" rel="noopener">original PDF</a>` : ''}</span>` : ''}</div>
          <div class="row-actions">
            <button class="btn btn-small" data-csv="${esc(s.id)}">${icon('download')} CSV</button>
            ${s.bundled ? '' : `<button class="btn btn-small btn-danger-outline" data-delsched="${esc(s.id)}">${icon('trash')} Remove</button>`}
          </div>
        </li>`).join('')}</ul>
      <details class="import-sched">
        <summary>Import a new schedule</summary>
        <p class="muted">When a new circular is published, download its CSV from the government open-data portal (data.gov.cy, “Πίνακας Επιδόματος Συντήρησης Εξωτερικού”) and import it here as it is: the dates are read from the file. You can also edit a CSV downloaded above and import it with its validity dates.</p>
        <form id="schedForm" class="grid grid-2">
          <label class="field span-2"><span>Name</span><input name="title" placeholder="e.g. MoF rates 2027–28"></label>
          <label class="field"><span>Valid from</span><input type="date" name="validFrom"></label>
          <label class="field"><span>Valid to</span><input type="date" name="validTo"></label>
          <label class="field span-2"><span>CSV file</span><input type="file" name="csv" accept=".csv,text/csv" required></label>
          <div class="span-2"><button class="btn btn-primary" type="submit">${icon('upload')} Import schedule</button></div>
        </form>
      </details>
    </section>

    <section class="block" aria-labelledby="h-split">
      <h2 id="h-split">How the daily rate is split</h2>
      <form id="splitForm">
        <div class="grid grid-2">
          <fieldset class="split"><legend>Hotel booking with breakfast</legend>
            ${Object.entries(sp.withBreakfast).map(([k, v]) => `<label class="field field-inline"><span>${COMPONENT_LABELS[k]}</span><input type="number" min="0" max="100" step="0.1" name="wb-${k}" value="${pct(v)}"> %</label>`).join('')}
          </fieldset>
          <fieldset class="split"><legend>Hotel booking without breakfast</legend>
            ${Object.entries(sp.withoutBreakfast).map(([k, v]) => `<label class="field field-inline"><span>${COMPONENT_LABELS[k]}</span><input type="number" min="0" max="100" step="0.1" name="wo-${k}" value="${pct(v)}"> %</label>`).join('')}
          </fieldset>
        </div>
        <p class="form-msg muted" id="splitMsg">Each set should add up to 100%.</p>
        <div class="page-actions"><button class="btn btn-primary" type="submit">Save shares</button><button class="btn btn-ghost" type="button" id="splitReset">Reset to spreadsheet values</button></div>
      </form>
    </section>

    <section class="block" aria-labelledby="h-data">
      <h2 id="h-data">Data on this device</h2>
      <p>${trips.length} trip${trips.length === 1 ? '' : 's'} stored${info.usage !== null ? `, using ${fmtSize(info.usage)}${info.quota ? ` of about ${fmtSize(info.quota)} available` : ''}` : ''}.
      ${info.persisted ? 'The browser has agreed to keep this data unless you clear it yourself.' : 'The browser may clear this data if the device runs low on space, so export a ZIP regularly.'}</p>
      <div class="page-actions">
        <button class="btn btn-primary" id="setExport">${icon('zip')} Export all to ZIP</button>
        <button class="btn" id="setImport">${icon('upload')} Import ZIP</button>
        ${info.persisted ? '' : `<button class="btn" id="persistBtn">Ask the browser to keep data</button>`}
        <button class="btn btn-danger-outline" id="wipe">${icon('trash')} Delete all data</button>
      </div>
    </section>

    <section class="block" aria-labelledby="h-about">
      <h2 id="h-about">About</h2>
      <p>Per diem &amp; claims ${APP_VERSION}. Works offline once loaded. Nothing is uploaded: trips and documents stay in this browser until you export them. Exchange rates come from the ECB (via frankfurter.dev) or open.er-api.com, and can always be typed in by hand.</p>
      ${state.installPrompt ? `<button class="btn" id="installBtn">Install as an app</button>` : ''}
    </section>
  </div>`;

  $$('[data-csv]').forEach((b) => b.addEventListener('click', () => {
    const s = state.schedules.find((x) => x.id === b.dataset.csv);
    download(new Blob(['﻿' + scheduleToCsv(s)], { type: 'text/csv' }), `rates_${s.validFrom}_${s.validTo}.csv`);
  }));
  $$('[data-delsched]').forEach((b) => b.addEventListener('click', async () => {
    await db.deleteSchedule(b.dataset.delsched);
    invalidateSchedules(); state.schedules = await loadSchedules(true); renderSettings();
  }));
  $('#schedForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      const text = await fd.get('csv').text();
      const known = [...new Set(state.schedules.flatMap((x) => x.countries.map((c) => c.country)))];
      const s = await importScheduleCsv(text, { title: fd.get('title'), validFrom: fd.get('validFrom'), validTo: fd.get('validTo') }, known);
      state.schedules = await loadSchedules(true);
      toast(`Imported ${s.title} with ${s.countries.length} countries`);
      renderSettings();
    } catch (err) { toast(err.message, { error: true, timeout: 8000 }); }
  });
  $('#splitForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const build = (pre, keys) => Object.fromEntries(keys.map((k) => [k, (Number(fd.get(`${pre}-${k}`)) || 0) / 100]));
    const next = { withBreakfast: build('wb', Object.keys(sp.withBreakfast)), withoutBreakfast: build('wo', Object.keys(sp.withoutBreakfast)) };
    const sum = (o) => Math.round(Object.values(o).reduce((a, b) => a + b, 0) * 1000) / 10;
    const a = sum(next.withBreakfast), b = sum(next.withoutBreakfast);
    if (a !== 100 || b !== 100) { $('#splitMsg').textContent = `The shares add up to ${a}% and ${b}%. Each set must add up to 100%.`; $('#splitMsg').classList.add('is-error'); return; }
    state.splits = next; await db.setKV('splits', next); toast('Shares saved');
    $('#splitMsg').textContent = 'Saved.'; $('#splitMsg').classList.remove('is-error');
  });
  $('#splitReset').addEventListener('click', async () => { state.splits = DEFAULT_SPLITS; await db.setKV('splits', DEFAULT_SPLITS); renderSettings(); toast('Shares reset to the spreadsheet values'); });
  $('#setExport').addEventListener('click', () => exportFlow());
  $('#setImport').addEventListener('click', () => $('#importInput').click());
  $('#persistBtn')?.addEventListener('click', async () => { const ok = await db.requestPersistence(); toast(ok ? 'The browser will keep your data.' : 'The browser declined. Installing the app usually helps.'); renderSettings(); });
  $('#installBtn')?.addEventListener('click', async () => { state.installPrompt.prompt(); await state.installPrompt.userChoice; state.installPrompt = null; renderSettings(); });
  $('#wipe').addEventListener('click', async () => {
    const files = await db.getAllFiles();
    dangerDialog({
      title: 'Delete all data?',
      body: `This removes all ${trips.length} trip${trips.length === 1 ? '' : 's'}, ${files.length} document${files.length === 1 ? '' : 's'}, imported rate schedules and settings from this device.`,
      confirmLabel: 'Delete everything',
      onConfirm: async () => {
        await db.clearAll();
        localStorage.removeItem('perdiem-fx-cache-v1');
        state.splits = DEFAULT_SPLITS; invalidateSchedules(); state.schedules = await loadSchedules(true);
        toast('All data deleted');
        location.hash = '#/';
      },
    });
  });
}

// ---------------------------------------------------------------- service worker
function registerSW() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  let reloading = false;
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      nw?.addEventListener('statechange', () => {
        if (nw.state === 'installed' && navigator.serviceWorker.controller) {
          toast('A new version is ready.', { action: 'Reload', timeout: 0, onAction: () => { reloading = true; nw.postMessage('skipWaiting'); } });
        }
      });
    });
  }).catch(() => { /* offline support unavailable */ });
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (reloading) location.reload(); });
}

init();
