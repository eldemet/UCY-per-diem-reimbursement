import * as db from './db.js';
import { loadSchedules, findCountry, scheduleToCsv, importScheduleCsv, invalidateSchedules, scheduleFor } from './rates.js';
import { eurRate, COMMON_CURRENCIES } from './fx.js';
import { DEFAULT_SPLITS, COMPONENT_LABELS, money, nightsBetween, hotelReimbursement, RULES } from './perdiem.js';
import { CATEGORIES, CAT, missingSlots, slotCount, INBOX, typeOptions, typeLabel, isOptional, categoryHint, migrateSlot } from './categories.js';
import { analyze, thumbnailOnly } from './suggest.js';
import { classify, suggestTripFromDocs } from './classify.js';
import { newTrip, newSegment, computeTrip, computeSegments, STATUSES, tripNights, fmtDate, tripLabel, slug, hotelActual, hotelBasisText, expenseEur, rulesOf, eventWindow, mealDaysOf } from './trip.js';
import { ENTITIES, AIRPORT_OPTIONS, formsFor, formAnswers, attachmentPlan, LINKS, KIOS_PROJECTS, asksProject, projectChoice, prefillUrl, OTHER_PROJECT, isOtherProject, KIOS_ARTICLE } from './ucyform.js';
import { buildSubmission, submissionZip, submissionZipName, fmtMB } from './submission.js';
import { OFFICIAL_DATASET_URL } from './official.js';
import { summaryHtml, setSummaryLogos } from './summary.js';
import { exportZip, readZip, storeImport, conflicts, download } from './zip.js';
import { buildPackage, printPdf } from './package.js';
import { initInstall, onInstallChange, isStandalone, device, installOffered, promptInstall, appUrl, qrSvg } from './install.js';
import { icon } from './icons.js';

const APP_VERSION = '1.7.2';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const today = () => new Date().toISOString().slice(0, 10);
const fmtSize = (b) => b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';
const eur = (n) => (n === null || n === undefined) ? '—' : '€' + money(n);
const ACCEPT = 'application/pdf,image/*,.pdf,.jpg,.jpeg,.png,.heic,.webp';

const DEFAULT_PROFILE = { entity: 'Κέντρο Aριστείας για Έρευνα και Καινοτομία - «ΚΟΙΟΣ»', department: '', rules: 'ucy' };
/** Άρθρο for new trips: the saved one, else "KIOS funding" for KIOS. */
const defaultArticle = (p = state.profile) => p.article ?? (asksProject(p) ? KIOS_ARTICLE : '');
const state = { schedules: [], splits: DEFAULT_SPLITS, profile: DEFAULT_PROFILE, highlight: new Set() };

/** A new trip with the person's saved UCY details and default rules. */
function freshTrip(over = {}) {
  const p = state.profile;
  return newTrip({ entity: p.entity || '', department: p.department || '', article: defaultArticle(p), rules: p.rules || 'ucy', ...over });
}
initInstall(); // as early as possible, so the browser's install offer is not missed
const main = $('#main');
let objectUrls = [];
const trackUrl = (u) => { objectUrls.push(u); return u; };

// ---------------------------------------------------------------- boot
async function init() {
  try {
    state.schedules = await loadSchedules();
    state.splits = await db.getKV('splits', DEFAULT_SPLITS);
    state.profile = { ...DEFAULT_PROFILE, ...(await db.getKV('profile', {})) };
    await migrateFiles();
  } catch (e) {
    main.innerHTML = `<div class="page"><h1>Storage is not available</h1><p>${esc(e.message)}. Private browsing modes can block it; open the app in a normal window.</p></div>`;
    return;
  }
  loadSummaryLogos();
  window.addEventListener('hashchange', route);
  // in-page links ("Sort them") scroll without changing the route
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-scroll]');
    if (!a) return;
    e.preventDefault();
    document.getElementById(a.getAttribute('href').slice(1))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  $('#importInput').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) importZipFlow(f); });
  registerSW();
  route();
}

/** One-off: e-tickets used to be filed as "Ticket booking". */
async function migrateFiles() {
  if (await db.getKV('migrated-1.7', false)) return;
  const all = await db.getAllFiles();
  for (const f of all) { const to = migrateSlot(f); if (to) await db.updateFile(f.id, to); }
  await db.setKV('migrated-1.7', true);
}

async function loadSummaryLogos() {
  const toDataUrl = async (url) => {
    try {
      const blob = await (await fetch(url)).blob();
      return await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => res(null); r.readAsDataURL(blob); });
    } catch { return null; }
  };
  setSummaryLogos([
    { src: await toDataUrl('icons/brand/ucy.png'), alt: 'University of Cyprus' },
    { src: await toDataUrl('icons/brand/kios.png'), alt: 'KIOS Research and Innovation Center of Excellence' },
  ]);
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
  if (data.kind === 'folders') toast('This ZIP was not made by the app: its documents are waiting in each trip’s “To sort” list with suggestions.', { timeout: 9000 });
  if (location.hash === '' || location.hash === '#/' || location.hash === '#') renderTrips(); else location.hash = '#/';
}

// ---------------------------------------------------------------- storing documents
/** Save uploaded files for a trip. They are read (text, thumbnail, suggestion) afterwards. */
async function storeDocuments(tripId, fileList, category = INBOX, slot = INBOX) {
  const list = [...(fileList || [])].filter((f) => f.size > 0);
  if (!list.length) return [];
  await db.requestPersistence();
  const out = [];
  for (const file of list) {
    const blob = new Blob([await file.arrayBuffer()], { type: file.type || (/\.pdf$/i.test(file.name) ? 'application/pdf' : 'application/octet-stream') });
    const rec = { id: db.uid(), tripId, category, slot, name: file.name, type: blob.type, size: blob.size, addedAt: new Date().toISOString(), pending: true, blob };
    await db.putFile(rec);
    const { blob: _b, ...meta } = rec;
    out.push(meta);
  }
  return out;
}

// ---------------------------------------------------------------- trips list
function passHtml(trip, files, { large = false } = {}) {
  const r = computeTrip(trip, state.schedules, state.splits);
  const total = slotCount(trip);
  const missing = missingSlots(trip, files).length;
  const done = total - missing;
  const toSort = files.filter((f) => f.category === INBOX).length;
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
      ${toSort ? `<div class="stub-sort">${toSort} to sort</div>` : ''}
      <div class="stub-amount"><span>Claim</span><b>${eur(r.grand)}</b></div>
    </div>
  </${Tag}>`;
}

async function renderTrips() {
  const trips = (await db.getTrips()).sort((a, b) => (b.depart || b.createdAt).localeCompare(a.depart || a.createdAt));
  const files = await db.getAllFiles();
  const byTrip = new Map();
  files.forEach(({ blob, thumb, ...m }) => { if (!byTrip.has(m.tripId)) byTrip.set(m.tripId, []); byTrip.get(m.tripId).push(m); });
  const last = await db.getKV('lastBackupAt');
  const stale = files.length && (!last || Date.now() - Date.parse(last) > 30 * 864e5);

  main.innerHTML = `
  <div class="page">
    <div class="page-head">
      <h1>Trips</h1>
      <div class="page-actions">
        <label class="btn btn-primary">${icon('upload')} New trip from documents<input type="file" multiple accept="${ACCEPT}" id="newFromDocs" class="sr"></label>
        <button class="btn" id="newTrip">${icon('plus')} New trip</button>
        <button class="btn" id="importBtn">${icon('upload')} Import ZIP</button>
        ${trips.length ? `<button class="btn" id="exportBtn">${icon('zip')} Export all</button>` : ''}
        ${installOffered() ? `<button class="btn" data-install>${icon('phone')} Install app</button>` : ''}
      </div>
    </div>
    ${installOffered() && device().mobile && !localStorage.getItem('perdiem-install-dismissed') ? `
      <div class="callout callout-install">${icon('phone')}<p><b>Install the app on this phone.</b> It opens from your home screen, works offline, and keeps your trips on the phone.</p>
        <div class="page-actions"><button class="btn btn-small btn-primary" data-install>Install</button><button class="btn btn-small btn-ghost" id="installLater">Not now</button></div></div>` : ''}
    ${stale ? `<div class="callout callout-warn">${icon('warn')}<p>Your documents live only in this browser. ${last ? `Last export: ${fmtDate(last.slice(0, 10))}.` : 'They have never been exported.'} Export a ZIP from time to time as a backup.</p><button class="btn btn-small" id="bannerExport">Export all</button></div>` : ''}
    ${trips.length ? `<div class="pass-list">${trips.map((t) => passHtml(t, byTrip.get(t.id) || [])).join('')}</div>` : `
      <div class="empty">
        ${icon('boarding', 'empty-ico')}
        <h2>No trips yet</h2>
        <p>Start a trip from its documents: choose all the tickets, boarding passes, receipts and invoices at once, and the app suggests what each one is and the trip dates. Already have earlier claims in a ZIP? Import it and they appear here.</p>
        <div class="page-actions"><label class="btn btn-primary">${icon('upload')} New trip from documents<input type="file" multiple accept="${ACCEPT}" data-newdocs class="sr"></label><button class="btn" data-new>${icon('plus')} New trip</button><button class="btn" data-import>${icon('upload')} Import ZIP</button></div>
      </div>`}
  </div>`;
  state.highlight = new Set();
  const create = async () => {
    const t = freshTrip();
    t.perDiem.segments[0].nightsAuto = true;
    await db.putTrip(t);
    location.hash = `#/trip/${t.id}`;
  };
  const createFromDocs = async (e) => {
    const list = [...e.target.files];
    e.target.value = '';
    if (!list.length) return;
    const t = freshTrip({ title: '' });
    t.perDiem.segments[0].nightsAuto = true;
    await db.putTrip(t);
    await storeDocuments(t.id, list);
    location.hash = `#/trip/${t.id}`;
  };
  $('#newFromDocs')?.addEventListener('change', createFromDocs);
  $('[data-newdocs]')?.addEventListener('change', createFromDocs);
  $('#newTrip')?.addEventListener('click', create);
  $('[data-new]')?.addEventListener('click', create);
  $('#importBtn')?.addEventListener('click', () => $('#importInput').click());
  $('[data-import]')?.addEventListener('click', () => $('#importInput').click());
  $('#exportBtn')?.addEventListener('click', () => exportFlow());
  $$('[data-install]').forEach((b) => b.addEventListener('click', installDialog));
  $('#installLater')?.addEventListener('click', (e) => { localStorage.setItem('perdiem-install-dismissed', '1'); e.target.closest('.callout').remove(); });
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
  const rules = () => (ctx.rules ? ctx.rules() : 'capped');

  function segCard(seg, i, row) {
    const { schedule, outOfRange, rate, calc, eurRate } = row;
    const country = findCountry(schedule, seg.country);
    const locs = country?.locations || [];
    const iso = rate?.iso || country?.iso || '';
    const curName = rate?.currency || country?.currency || '';
    const showFx = rate && iso !== 'EUR';
    const ucy = rules() === 'ucy';
    const prov = seg.provided || {};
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
      ${ucy ? `
      <div class="seg-provided">
        <span class="seg-provided-label">Meals provided by the organisers</span>
        <label class="field field-inline"><span>Lunches</span><input type="number" inputmode="numeric" min="0" step="1" data-k="provided" data-c="lunch" value="${esc(prov.lunch || 0)}"></label>
        <label class="field field-inline"><span>Dinners</span><input type="number" inputmode="numeric" min="0" step="1" data-k="provided" data-c="dinner" value="${esc(prov.dinner || 0)}"></label>
        <span class="muted">Each is deducted at 20%, light lunches and dinners included.</span>
      </div>` : `
      <fieldset class="seg-toggle">
        <legend>Hotel booking</legend>
        <label><input type="radio" name="bf-${seg.id}" value="1" data-k="breakfast" ${seg.breakfastIncluded ? 'checked' : ''}> Includes breakfast</label>
        <label><input type="radio" name="bf-${seg.id}" value="0" data-k="breakfast" ${seg.breakfastIncluded ? '' : 'checked'}> Without breakfast</label>
      </fieldset>`}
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
            <td>${c.cap ? `<span class="cap-label">${esc(c.label)} <span class="muted">(maximum)</span></span>` : `<label class="claim"><input type="checkbox" data-k="claim" data-c="${c.key}" ${c.included ? 'checked' : ''}> ${esc(c.label)}</label>`}</td>
            <td class="n">${Math.round(c.share * 100)}%</td>
            <td class="n" data-cell="perDay">${money(c.perDay)}</td>
            <td class="n"><input class="days" type="number" inputmode="numeric" min="0" step="1" data-k="days" data-c="${c.key}" value="${c.days}" aria-label="${esc(c.label)} days"></td>
            <td class="n" data-cell="total">${money(c.total)}</td>
            <td class="n" data-cell="eur">${money(c.totalEur)}</td>
          </tr>`).join('')}
        </tbody>
        <tfoot><tr><td>${ucy ? 'Per diem to claim' : 'Meals to claim'}</td><td></td><td></td><td></td><td class="n" data-cell="mealsClaimed">${money(ucy ? calc.claimed : calc.mealsClaimed)}</td><td class="n" data-cell="mealsClaimedEur">${money(ucy ? calc.claimedEur : calc.mealsClaimedEur)}</td></tr></tfoot>
      </table>
      </div>` : `<p class="muted seg-empty">Choose a country and city to see the daily rate.</p>`}
    </div>`;
  }

  function compute() { return computeSegments(ctx.segments, state.schedules, ctx.date(), splits(), rules()); }

  function totalsHtml(res) {
    const t = res.totals;
    const missingFx = res.rows.some((r) => r.rate && !r.eurRate);
    if (rules() === 'ucy') {
      const total = t.mealsEur === null || t.overnightEur === null ? null : Math.round((t.mealsEur + t.overnightEur) * 100) / 100;
      return `<div class="seg-total">
        <div class="seg-total-main"><span>Per diem to claim</span><b>${eur(total)}</b></div>
        <dl class="seg-break">
          <div><dt>Overnight allowance (lump sum)</dt><dd>${eur(t.overnightEur)}</dd></div>
          <div><dt>Meals</dt><dd>${eur(t.mealsEur)}</dd></div>
        </dl>
        <p class="seg-why">UCY policy 228/2026: 60% of the daily rate for each night, without receipts, plus 20% each for lunch and dinner, less any meals provided. Meals on the departure and return days count half, which comes to one full day of meals per night.</p>
        ${missingFx ? '<p class="seg-why">Add the EUR rate for every stay to see the totals in euro.</p>' : ''}
      </div>`;
    }
    const actual = ctx.hotelActual ? ctx.hotelActual() : { eur: null, state: 'missing' };
    const h = hotelReimbursement(t.hotelAllowanceEur, actual.eur);
    const total = t.mealsEur === null || h.eur === null ? null : Math.round((t.mealsEur + h.eur) * 100) / 100;
    return `<div class="seg-total">
      <div class="seg-total-main"><span>Meals and hotel to claim</span><b>${eur(total)}</b></div>
      <dl class="seg-break">
        <div><dt>Meals (per diem)</dt><dd>${eur(t.mealsEur)}</dd></div>
        <div><dt>Hotel allowance (maximum)</dt><dd>${eur(t.hotelAllowanceEur)}</dd></div>
        <div><dt>Actual hotel cost</dt><dd>${actual.state === 'none' ? 'none' : eur(actual.eur)}</dd></div>
        <div><dt>Hotel reimbursed</dt><dd>${eur(h.eur)}</dd></div>
      </dl>
      <p class="seg-why">${h.basis === 'missing-cost' ? esc(ctx.hotelMissingText || 'Enter the actual hotel cost.') : `Hotel: ${esc(hotelBasisText(h))}.`}
        The hotel is paid at its actual cost, up to the hotel share of the per diem.</p>
      ${missingFx ? '<p class="seg-why">Add the EUR rate for every stay to see the totals in euro.</p>' : ''}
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
      const ucyNow = rules() === 'ucy';
      card.querySelector('[data-cell="mealsClaimed"]').textContent = money(ucyNow ? calc.claimed : calc.mealsClaimed);
      card.querySelector('[data-cell="mealsClaimedEur"]').textContent = money(ucyNow ? calc.claimedEur : calc.mealsClaimedEur);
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
    } else if (k === 'provided') {
      seg.provided = { ...(seg.provided || {}), [el.dataset.c]: Math.max(0, parseInt(el.value, 10) || 0) };
      if (seg.days) delete seg.days[el.dataset.c];   // the provided meals set the days again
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
  const updateTotals = () => { const el = container.querySelector('[data-cell="totals"]'); if (el) el.innerHTML = totalsHtml(compute()); };
  return { render, updateNumbers, updateTotals, refetchFx: () => ctx.segments.forEach((s) => { if (!s.fx?.manual) fetchFx(s, { silent: true }); }) };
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

    <section class="block" aria-labelledby="h-intake">
      <h2 id="h-intake">Documents</h2>
      <div class="intake ${files.length ? 'intake-compact' : ''}" id="intake">
        ${icon('upload', 'intake-ico')}
        <div class="intake-text">
          <p><b>${files.length ? 'Add more documents' : 'Start by adding every document for this trip'}</b></p>
          <p class="muted">Tickets, boarding passes, receipts, invoices, bank receipts and the agenda, as PDFs or photos. Drop them here or choose files. The app reads each one and suggests what it is, so you can sort them next.</p>
        </div>
        <label class="btn btn-primary">${icon('upload')} Choose files<input type="file" multiple accept="${ACCEPT}" data-intake class="sr"></label>
      </div>
      <div id="tripHint"></div>
      <div id="inbox"></div>
    </section>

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
        <label class="field"><span>Event starts</span><input type="date" data-f="eventFrom" value="${esc(trip.eventFrom || '')}"></label>
        <label class="field"><span>Event ends</span><input type="date" data-f="eventTo" value="${esc(trip.eventTo || '')}" min="${esc(trip.eventFrom || '')}"></label>
        <p class="span-2 field-note" id="eventNote"></p>
        <label class="field span-2"><span>Notes</span><textarea data-f="notes" rows="2">${esc(trip.notes)}</textarea></label>
      </div>
      <datalist id="airports"><option value="LCA">Larnaca</option><option value="PFO">Paphos</option></datalist>
      <fieldset class="ucy-details">
        <legend>${icon('form')} For the UCY form</legend>
        <div class="grid grid-2">
          <label class="field span-2"><span>Τμήμα / Οντότητα <span class="muted">(entity)</span></span><select data-f="entity">
            <option value="">Choose…</option>${ENTITIES.map((e) => `<option ${e === trip.entity ? 'selected' : ''}>${esc(e)}</option>`).join('')}</select></label>
          <label class="field span-2 ${asksProject(trip) ? '' : 'hidden'}" data-wrap="formProject"><span>Αριθμός / Ακρωνύμιο Ερευνητικού Έργου <span class="muted">(research project, asked for KIOS)</span></span><select data-f="formProject">
            <option value="">Choose…</option>${KIOS_PROJECTS.map((p) => `<option ${!isOtherProject(trip) && p === projectChoice(trip) ? 'selected' : ''}>${esc(p)}</option>`).join('')}
            <option value="${OTHER_PROJECT}" ${isOtherProject(trip) ? 'selected' : ''}>Other project (type its name)</option></select></label>
          <label class="field span-2 ${asksProject(trip) && isOtherProject(trip) ? '' : 'hidden'}" data-wrap="formProjectOther"><span>Project name or number</span>
            <input data-f="formProjectOther" value="${esc(trip.formProjectOther || '')}" placeholder="e.g. 916000-NEWPROJECT">
            <span class="field-note">The form’s list has no “Other”, so choose the nearest option there; this name goes into the comments for the office.</span></label>
          <label class="field"><span>Τμήμα <span class="muted">(department code)</span></span><input data-f="department" value="${esc(trip.department || '')}" placeholder="e.g. ΗΜΜΥ"></label>
          <label class="field"><span>Άρθρο <span class="muted">(budget article)</span></span><input data-f="article" list="articles" value="${esc(trip.article || '')}" placeholder="${asksProject(trip) ? KIOS_ARTICLE : ''}"></label>
          <datalist id="articles"><option value="${KIOS_ARTICLE}"></option></datalist>
          <label class="field span-2"><span>Getting to the airport in Cyprus</span><select data-f="airport">${AIRPORT_OPTIONS.map((o) => `<option value="${o.key}" ${(trip.airport || '') === o.key ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select></label>
          <label class="check span-2"><input type="checkbox" data-f="agencyPays" ${trip.agencyPays ? 'checked' : ''}> The University pays the travel agency for the air ticket</label>
          <label class="check span-2"><input type="checkbox" data-f="advance" ${trip.advance ? 'checked' : ''}> Advance payment before the trip <span class="muted">(two forms: before departure and after return)</span></label>
          <label class="check span-2"><input type="checkbox" data-f="otherFunding" ${trip.otherFunding ? 'checked' : ''}> Another body covers part of the trip</label>
          <label class="field span-2 ${trip.otherFunding ? '' : 'hidden'}" data-wrap="otherFunding"><span>What it covers <span class="muted">(body, accommodation, meals, amount)</span></span><input data-f="otherFundingDetails" value="${esc(trip.otherFundingDetails || '')}"></label>
          <label class="field"><span>Traveller <span class="muted">(only if not you)</span></span><input data-f="traveller" value="${esc(trip.traveller || '')}"></label>
          <label class="field"><span>Days of meal allowance</span><input type="number" inputmode="numeric" min="0" step="1" data-f="mealDays" value="${trip.mealDays ?? ''}" placeholder="${mealDaysOf({ ...trip, mealDays: null })}"></label>
          <label class="field span-2"><span>Comments for the office</span><textarea data-f="formComments" rows="2">${esc(trip.formComments || '')}</textarea></label>
        </div>
      </fieldset>
    </section>

    <section class="block" aria-labelledby="h-pd">
      <h2 id="h-pd">Per diem</h2>
      <fieldset class="rules-toggle">
        <legend>How the stay is paid</legend>
        ${Object.values(RULES).map((r) => `<label class="rule-opt"><input type="radio" name="rules" value="${r.key}" ${rulesOf(trip) === r.key ? 'checked' : ''}><span><b>${esc(r.label)}</b><span class="muted">${esc(r.help)}</span></span></label>`).join('')}
      </fieldset>
      <div id="segs"></div>
    </section>

    <section class="block" aria-labelledby="h-docs">
      <h2 id="h-docs">Expenses and checklist</h2>
      <p class="muted">Sorted documents appear under each item; open one to edit its details. The amount paid for each item fills in from its bank receipts. Tick “Not needed” for anything that does not apply to this trip.</p>
      <div id="docs"></div>
    </section>

    <section class="block" aria-labelledby="h-sum">
      <h2 id="h-sum">Claim total</h2>
      <div id="totals"></div>
      <div class="package">
        <div class="package-text">
          <h3>Claim package</h3>
          <p class="muted">One PDF ready to submit: the claim summary first, then every document in checklist order. Pages are numbered and the summary lists the page of each document.</p>
        </div>
        <div class="page-actions">
          <button class="btn btn-primary" id="pkgDownload">${icon('download')} Download claim package</button>
          <button class="btn" id="pkgPrint">${icon('print')} Print claim package</button>
        </div>
      </div>
      <div class="page-actions">
        <button class="btn" id="printBtn">${icon('print')} Print summary only</button>
        <button class="btn" id="exportTrip">${icon('zip')} Export trip as ZIP</button>
        <button class="btn btn-danger-outline" id="deleteTrip">${icon('trash')} Delete trip</button>
      </div>
    </section>

    <section class="block" aria-labelledby="h-ucy">
      <h2 id="h-ucy">Submit to UCY</h2>
      <p class="muted">The answers for the University’s electronic form, and one PDF per attachment (Επισυναπτόμενο 1–8) under the form’s 10 MB limit, so the office can fill it in directly.</p>
      <div class="page-actions">
        <button class="btn btn-primary" id="ucyZip">${icon('zip')} Download everything for the office (ZIP)</button>
      </div>
      <div id="ucyForms"></div>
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
    if (editorReady) editor.updateTotals();
    updateHotelHint();
    renderEventNote();
    renderSubmissionSoon();
    const md = $('[data-f="mealDays"]');
    if (md) md.placeholder = mealDaysOf({ ...trip, mealDays: null });
  }
  function renderEventNote() {
    const el = $('#eventNote');
    const ev = eventWindow(trip);
    if (!ev) { el.textContent = 'Optional. Costs are claimable from the day before the event to the day after.'; el.classList.remove('is-warn'); return; }
    const off = [ev.early ? `leaves before ${fmtDate(ev.from)}` : '', ev.late ? `returns after ${fmtDate(ev.until)}` : ''].filter(Boolean);
    el.textContent = off.length ? `The trip ${off.join(' and ')}: costs are claimable from the day before the event to the day after, so the office may not pay the extra days.`
      : `The trip is within the claimable period, ${fmtDate(ev.from)} to ${fmtDate(ev.until)}.`;
    el.classList.toggle('is-warn', off.length > 0);
  }
  function updateHotelHint() {
    const el = main.querySelector('[data-hotelhint]');
    if (!el) return;
    if (rulesOf(trip) === 'ucy') { el.textContent = ''; return; }
    const h = computeTrip(trip, state.schedules, state.splits).hotel;
    el.textContent = h.basis === 'actual' || h.basis === 'cap'
      ? `Reimbursed ${eur(h.eur)}: ${hotelBasisText(h)} of ${eur(h.allowanceEur)}.`
      : h.basis === 'missing-allowance' ? 'Reimbursed up to the hotel allowance, which needs the destination under Per diem.'
      : 'Reimbursed at its actual cost, up to the hotel allowance worked out under Per diem.';
  }
  let editorReady = false;

  function renderTotals() {
    const r = computeTrip(trip, state.schedules, state.splits);
    const miss = missingSlots(trip, files);
    const toSort = files.filter((f) => f.category === INBOX).length;
    $('#totals').innerHTML = `${toSort ? `<div class="callout callout-warn">${icon('warn')}<p>${toSort} document${toSort === 1 ? ' is' : 's are'} not sorted yet. <a href="#h-intake" data-scroll>Sort them</a> so the checklist and amounts are complete.</p></div>` : ''}
      <table class="totals">
        ${r.rules === 'ucy' ? `<tr><td>Overnight allowance <span class="muted">(lump sum, 60% of the daily rate, no receipt)</span></td><td class="n">${eur(r.hotel.eur)}</td></tr>
        <tr><td>Meals <span class="muted">(lunch and dinner, 20% each)</span></td><td class="n">${eur(r.mealsEur)}</td></tr>` : `
        <tr><td>Meals (per diem)</td><td class="n">${eur(r.mealsEur)}</td></tr>
        <tr><td>Hotel <span class="muted">(${esc(hotelBasisText(r.hotel))}${r.hotel.actualEur > 0 && r.hotel.allowanceEur !== null ? `: actual ${eur(r.hotel.actualEur)}, maximum ${eur(r.hotel.allowanceEur)}` : ''})</span></td><td class="n">${eur(r.hotel.eur)}</td></tr>`}
        ${r.expenses.map((e) => `<tr class="sub"><td>${esc(e.category.title)}${e.note ? ` <span class="muted">(${esc(e.note)})</span>` : ''}</td><td class="n">${eur(e.eur)}</td></tr>`).join('')}
        <tr><td>Other expenses</td><td class="n">${eur(r.expensesEur)}</td></tr>
        <tr class="grand"><td>Total claim</td><td class="n">${eur(r.grand)}</td></tr>
      </table>
      ${miss.length ? `<div class="callout">${icon('file')}<div><p><b>${miss.length} document${miss.length === 1 ? '' : 's'} still missing</b></p><ul class="miss-list">${miss.map((m) => `<li>${esc(m.category.title)}: ${esc(m.slot.label)}</li>`).join('')}</ul></div></div>`
        : `<div class="callout callout-ok">${icon('check')}<p>All documents are in.</p></div>`}`;
  }

  // ------------------------------------------------------------ Submit to UCY
  let subTimer = null;
  function renderSubmissionSoon() { clearTimeout(subTimer); subTimer = setTimeout(renderSubmission, 250); }
  const formByKey = (k) => formsFor(trip).find((f) => f.key === k);
  function renderSubmission() {
    const el = $('#ucyForms');
    if (!el) return;
    const toSort = files.filter((f) => f.category === INBOX).length;
    el.innerHTML = formsFor(trip).map((form) => {
      const answers = formAnswers(trip, files, state.schedules, state.splits, form);
      const plan = attachmentPlan(form, files, trip);
      const missingA = answers.filter((x) => x.missing).length;
      return `<div class="ucyform" data-form="${form.key}">
        <div class="ucyform-head">
          <div><h3 lang="el">${esc(form.title)}</h3><p class="muted">${esc(form.en)}. ${esc(form.when)}</p></div>
          <div class="page-actions">
            <a class="btn btn-small" href="${esc(prefillUrl(form, answers))}" target="_blank" rel="noopener">${icon('link')} Open the form</a>
            <button class="btn btn-small" data-sheet="${form.key}">${icon('download')} Answers sheet</button>
          </div>
        </div>
        ${missingA ? `<div class="callout callout-warn">${icon('warn')}<p>${missingA} answer${missingA === 1 ? ' is' : 's are'} missing. Fill ${missingA === 1 ? 'it' : 'them'} in under Trip details, “For the UCY form”.</p></div>` : ''}
        <ol class="answers">${answers.map((x, i) => `
          <li class="${x.missing ? 'is-missing' : ''}">
            <span class="q-n">${esc(x.n)}</span>
            <div class="q-body"><span class="q" lang="el">${esc(x.q)}</span><span class="q-en">${esc(x.en)}</span>
              <span class="a" lang="el">${x.a ? esc(x.a).replace(/\n/g, '<br>') : x.missing ? 'Missing' : '—'}</span>
              ${x.note ? `<span class="a-note">${esc(x.note)}</span>` : ''}</div>
            ${x.a ? `<button class="btn-icon" data-copy="${form.key}:${i}" title="Copy answer ${esc(x.n)}">${icon('copy')}<span class="sr">Copy answer ${esc(x.n)}</span></button>` : '<span></span>'}
          </li>`).join('')}</ol>
        <h4 class="atts-head">Attachments</h4>
        <ul class="atts">${plan.map((a) => `
          <li class="${a.docs.length ? '' : 'is-empty'} ${a.required && !a.docs.length ? 'is-missing' : ''}">
            <span class="att-n">${a.n}</span>
            <div class="att-body"><span class="q" lang="el">Επισυναπτόμενο ${a.n} – ${esc(a.title)}</span>
              <span class="muted">${a.docs.length ? `${a.docs.length} document${a.docs.length === 1 ? '' : 's'}: ${esc([...new Set(a.docs.map((d) => d.label))].join('; '))}` : a.required ? 'Required: nothing filed yet' : 'Nothing for this attachment'}</span></div>
            ${a.docs.length ? `<button class="btn btn-small" data-att="${form.key}:${a.n}">${icon('download')} PDF</button>` : '<span></span>'}
          </li>`).join('')}</ul>
        <div class="ucyform-submit">
          <div><b>Submit the collected information</b>
            <span class="muted">Opens “<span lang="el">${esc(form.title)}</span>” in a new tab (UCY sign-in). Upload the attachment PDFs and paste any answer still empty. The link carries your answers; the form fills them in once the University turns on pre-filled links for it.</span></div>
          <a class="btn btn-primary" href="${esc(prefillUrl(form, answers))}" target="_blank" rel="noopener">${icon('form')} Go to the form</a>
        </div>
      </div>`;
    }).join('') + (toSort ? `<div class="callout callout-warn">${icon('warn')}<p>${toSort} document${toSort === 1 ? ' is' : 's are'} not sorted and will not be attached. <a href="#h-intake" data-scroll>Sort them</a> first.</p></div>` : '')
      + (rulesOf(trip) === 'ucy' && files.some((f) => f.category === 'hotel') ? `<p class="muted">Hotel documents are not attached: under the UCY policy the overnight allowance is paid without receipts. For an approved exception, choose “Actual hotel cost” under Per diem.</p>` : '');
  }

  let subBusy = false;
  async function runSubmission(label, work) {
    if (subBusy) return;
    subBusy = true;
    const buttons = $$('#ucyZip, #ucyForms button');
    buttons.forEach((b) => { b.disabled = true; });
    const t = toast(label, { timeout: 0 });
    try {
      await work((msg) => { t.querySelector('span').textContent = msg; });
    } catch (err) {
      toast(`Could not prepare the files: ${err.message}`, { error: true, timeout: 9000 });
    } finally {
      t.remove(); subBusy = false;
      buttons.forEach((b) => { b.disabled = false; });
    }
  }
  const warnText = (w) => (w.length ? ` Check: ${w.slice(0, 2).join('; ')}${w.length > 2 ? ` (+${w.length - 2} more)` : ''}.` : '');

  $('#ucyForms').addEventListener('click', async (e) => {
    const copy = e.target.closest('[data-copy]');
    if (copy) {
      const [fk, i] = copy.dataset.copy.split(':');
      const x = formAnswers(trip, files, state.schedules, state.splits, formByKey(fk))[Number(i)];
      try { await navigator.clipboard.writeText(x.a); toast(`Copied answer ${x.n}`); }
      catch { toast('This browser does not allow copying here. Select the text instead.', { error: true }); }
      return;
    }
    const att = e.target.closest('[data-att]'), sheet = e.target.closest('[data-sheet]');
    if (!att && !sheet) return;
    const [fk, n] = (att ? att.dataset.att : sheet.dataset.sheet).split(':');
    const form = formByKey(fk);
    if (att) {
      await runSubmission(`Preparing attachment ${n}…`, async (say) => {
        const res = await buildSubmission(trip, state.schedules, state.splits, { forms: [form], only: Number(n), onProgress: say });
        const a = res.forms[0].built[0];
        if (a.parts.length === 1) download(a.parts[0].blob, a.parts[0].name);
        else {
          const zip = new window.JSZip();
          a.parts.forEach((p) => zip.file(p.name, p.blob));
          download(await zip.generateAsync({ type: 'blob', compression: 'STORE' }), `Επισυναπτόμενο ${a.n}.zip`);
        }
        toast(`Saved attachment ${a.n}: ${a.parts.length} file${a.parts.length === 1 ? '' : 's'}, ${fmtMB(a.parts.reduce((s, p) => s + p.size, 0))}.${warnText(a.warnings)}`, { timeout: 8000 });
      });
    } else {
      await runSubmission('Preparing the answers sheet…', async (say) => {
        const res = await buildSubmission(trip, state.schedules, state.splits, { forms: [form], onProgress: say });
        const x = res.forms[0];
        download(x.answersPdf, `Στοιχεία φόρμας - ${slug(tripLabel(trip))}.pdf`);
        toast(`Saved the answers sheet.${warnText(res.warnings)}`, { timeout: 7000 });
      });
    }
  });
  $('#ucyZip').addEventListener('click', () => runSubmission('Preparing the files for the office…', async (say) => {
    const res = await buildSubmission(trip, state.schedules, state.splits, { onProgress: say });
    say('Packing the ZIP…');
    const blob = await submissionZip(trip, res);
    const name = submissionZipName(trip);
    download(blob, name);
    const n = res.forms.reduce((k, x) => k + x.built.reduce((m, a) => m + a.parts.length, 0), 0);
    toast(`Saved ${name}: ${n} attachment file${n === 1 ? '' : 's'} and the answers, ${fmtMB(blob.size)}.${warnText(res.warnings)}`, { timeout: 9000 });
  }));

  // details form
  main.querySelector('[aria-labelledby="h-details"]').addEventListener('input', (e) => {
    const f = e.target.dataset.f;
    if (!f) return;
    let v = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    if (f === 'origin' || f === 'destCode') { v = v.toUpperCase(); e.target.value = v; }
    if (f === 'mealDays') v = v === '' ? null : Math.max(0, parseInt(v, 10) || 0);
    trip[f] = v;
    if (f === 'otherFunding') main.querySelector('[data-wrap="otherFunding"]').classList.toggle('hidden', !v);
    if (f === 'entity' || f === 'formProject') {
      if (f === 'formProject' && v === OTHER_PROJECT && !trip.formProjectOther && trip.project) {
        trip.formProjectOther = trip.project;
        $('[data-f="formProjectOther"]').value = trip.project;
      }
      main.querySelector('[data-wrap="formProject"]').classList.toggle('hidden', !asksProject(trip));
      $('[data-f="article"]').placeholder = asksProject(trip) ? KIOS_ARTICLE : '';
      main.querySelector('[data-wrap="formProjectOther"]').classList.toggle('hidden', !(asksProject(trip) && isOtherProject(trip)));
      if (f === 'formProject' && v === OTHER_PROJECT) $('[data-f="formProjectOther"]').focus();
    }
    if (f === 'project' && !trip.formProject) { const sel = $('[data-f="formProject"]'); if (sel) sel.value = projectChoice(trip); }
    if (f === 'eventFrom') $('[data-f="eventTo"]').min = v || '';
    if (f === 'airport') {
      // parking receipts only matter with a car parked at the airport
      const hasParking = files.some((x) => x.category === 'parking');
      if (v === 'carParking' || hasParking) delete trip.na.parking; else trip.na.parking = true;
      renderDocs();
    }
    if (f === 'depart' || f === 'return') {
      const md = $('[data-f="mealDays"]');
      if (md) md.placeholder = mealDaysOf({ ...trip, mealDays: null });
    }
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
    rules: () => rulesOf(trip),
    hotelActual: () => hotelActual(trip),
    hotelMissingText: 'Enter the hotel’s amount paid under Expenses and checklist (or tick Not needed there).',
    onChange: ({ structural }) => {
      const s0 = trip.perDiem.segments[0];
      if (structural && s0?.location && !trip.destCity && !/^(All areas|Elsewhere)/.test(s0.location)) {
        trip.destCity = s0.location.replace(/\s*\(.*\)$/, '');
        $('[data-f="destCity"]').value = trip.destCity;
      }
      changed();
    },
  });

  editorReady = true;
  main.querySelector('.rules-toggle').addEventListener('change', (e) => {
    if (e.target.name !== 'rules') return;
    trip.rules = e.target.value;
    editor.render(); renderDocs(); changed();
  });

  // ------------------------------------------------------------ documents
  const docs = $('#docs');
  const inboxEl = $('#inbox');
  const isImgType = (f) => (f.type || '').startsWith('image/') && !/hei[cf]/.test(f.type || '');
  const fileById = (id) => files.find((f) => f.id === id);
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  const byName = (a, b) => collator.compare(a.name, b.name);
  /** date, amount (bank receipts only) and description, for the one-line summary of a filed document */
  const docMetaLine = (f, isBank = f.slot === 'bank') => [f.date ? fmtDate(f.date) : '',
    isBank && Number(f.amount) > 0 ? `${money(Number(f.amount))} ${f.currency || 'EUR'}` : '', f.desc || ''].filter(Boolean);

  function currencyOptions(selected) {
    const list = [...new Set([selected || 'EUR', ...COMMON_CURRENCIES])];
    return list.map((c) => `<option ${c === (selected || 'EUR') ? 'selected' : ''}>${c}</option>`).join('');
  }

  function docRow(f) {
    const inInbox = f.category === INBOX;
    const sug = f.suggestion;
    const suggested = sug?.category && sug?.slot ? `${sug.category}:${sug.slot}` : '';
    const sel = inInbox ? (f.choice || suggested) : `${f.category}:${f.slot}`;
    const thumb = f.hasThumb || isImgType(f) ? `<img data-thumb="${f.id}" alt="">` : icon('file');
    let hint = '';
    if (inInbox) {
      if (f.pending) hint = 'Reading the document…';
      else if (suggested) hint = `Suggested: ${esc(typeLabel(suggested))}${sug.reasons?.length ? ` (found “${sug.reasons.slice(0, 3).map(esc).join('”, “')}”)` : ''}.`;
      else if (sug?.slot === 'bank') hint = 'Looks like a bank receipt. Choose the item it pays for.';
      else if (sug?.hasText) hint = 'Could not tell what this is. Choose the type.';
      else hint = 'No readable text (photo or scan). Choose the type.';
    }
    const isBank = sel.endsWith(':bank');
    const metaLine = docMetaLine(f, isBank).map(esc).join(', ');
    return `<li class="doc ${inInbox ? 'doc-inbox' : ''} ${f.pending ? 'is-pending' : ''}" data-file="${f.id}">
      <button class="file-thumb" data-act="view" aria-label="View ${esc(f.name)}">${thumb}<span class="ext">${esc((f.name.split('.').pop() || '').slice(0, 4))}</span></button>
      <div class="doc-main">
        <div class="doc-name"><span class="file-name">${esc(f.name)}</span><span class="muted">${fmtSize(f.size || 0)}</span></div>
        ${inInbox ? `<p class="doc-hint ${suggested ? 'has-suggestion' : ''}">${hint}</p>`
          : `<button class="doc-meta" data-act="toggle" aria-expanded="false">${f.pending ? 'Reading the document…' : metaLine || (isBank ? 'Add date, amount and description' : 'Add date and description')}</button>`}
        <fieldset class="doc-fields ${inInbox ? '' : 'hidden'}" ${f.pending ? 'disabled' : ''}>
          <label class="field field-type"><span>Type</span><select data-m="type">
            ${inInbox ? `<option value="">Choose type…</option>` : ''}${typeOptions(sel)}</select></label>
          <label class="field"><span>Date</span><input type="date" data-m="date" value="${esc(f.date || '')}"></label>
          <label class="field amt-field ${isBank ? '' : 'hidden'}"><span>Amount paid</span><input type="number" inputmode="decimal" min="0" step="0.01" data-m="amount" value="${f.amount ?? ''}"></label>
          <label class="field amt-field ${isBank ? '' : 'hidden'}"><span>Currency</span><select data-m="currency">${currencyOptions(f.currency)}</select></label>
          <label class="field field-desc"><span>Description</span><input data-m="desc" value="${esc(f.desc || '')}" placeholder="e.g. Hotel Amigo, 3 nights"></label>
        </fieldset>
      </div>
      <div class="doc-actions">
        ${inInbox ? `<button class="btn btn-small btn-primary" data-act="file" ${!sel || f.pending ? 'disabled' : ''}>File</button>` : ''}
        <button class="btn-icon" data-act="remove-file" title="Remove">${icon('trash')}<span class="sr">Remove</span></button>
      </div>
    </li>`;
  }

  // --- the To-sort tray
  function renderInbox() {
    const inbox = files.filter((f) => f.category === INBOX).sort(byName);
    const ready = inbox.filter((f) => !f.pending && (f.choice || (f.suggestion?.category && f.suggestion?.slot)));
    const reading = files.filter((f) => f.pending).length;
    if (!inbox.length) {
      inboxEl.innerHTML = files.length ? `<p class="muted inbox-done">${icon('check')} Every document is sorted. They are listed under Expenses and checklist.</p>` : '';
    } else {
      inboxEl.innerHTML = `
        <div class="inbox-head">
          <h3>To sort <span class="count">${inbox.length}</span></h3>
          <span class="muted" role="status">${reading ? `Reading ${reading} document${reading === 1 ? '' : 's'}…` : 'Check each suggestion, correct it if needed, then file it.'}</span>
          <button class="btn btn-primary" data-act="file-all" ${ready.length ? '' : 'disabled'}>${icon('check')} File ${ready.length === inbox.length ? 'all' : ready.length} with a type</button>
        </div>
        <ul class="docs">${inbox.map(docRow).join('')}</ul>`;
    }
    renderTripHint();
    loadThumbs(inboxEl);
  }

  function refreshRow(id) {
    const f = fileById(id);
    const li = main.querySelector(`li[data-file="${id}"]`);
    if (!f || !li) return;
    const tmp = document.createElement('div');
    tmp.innerHTML = docRow(f);
    const fresh = tmp.firstElementChild;
    if (li.querySelector('.doc-fields:not(.hidden)') && f.category !== INBOX) {
      fresh.querySelector('.doc-fields').classList.remove('hidden');
      fresh.querySelector('.doc-meta')?.setAttribute('aria-expanded', 'true');
    }
    li.replaceWith(fresh);
    loadThumbs(fresh);
  }

  // --- suggestions for the trip itself (dates, route) from boarding passes and tickets
  function renderTripHint() {
    const el = $('#tripHint');
    const s = suggestTripFromDocs(files);
    const can = {};
    if (!trip.depart && s.depart) can.depart = s.depart;
    if (!trip.return && s.return) can.return = s.return;
    if (!trip.destCode && s.destCode) can.destCode = s.destCode;
    if (s.origin && s.origin !== trip.origin && (!trip.origin || trip.origin === 'LCA')) can.origin = s.origin;
    if (!Object.keys(can).length) { el.innerHTML = ''; return; }
    const parts = [];
    if (can.depart || can.return) parts.push(`${fmtDate(can.depart || trip.depart) || '…'} to ${fmtDate(can.return || trip.return) || '…'}`);
    if (can.destCode || can.origin) parts.push(`${can.origin || trip.origin || '…'} → ${can.destCode || trip.destCode || '…'}`);
    el.innerHTML = `<div class="callout">${icon('boarding')}<p>Your boarding passes and tickets suggest ${esc(parts.join(', '))}.</p>
      <button class="btn btn-small" data-act="use-trip">Use for this trip</button></div>`;
    el.querySelector('[data-act="use-trip"]').onclick = () => {
      Object.assign(trip, can);
      for (const k of Object.keys(can)) { const inp = $(`[data-f="${k}"]`); if (inp) inp.value = can[k]; }
      $('[data-f="return"]').min = trip.depart || '';
      const segs = trip.perDiem.segments;
      if (segs.length === 1 && segs[0].nightsAuto !== false) segs[0].nights = tripNights(trip);
      editor.render(); editor.refetchFx();
      renderTripHint(); changed();
      toast('Trip dates and route updated');
    };
  }

  // --- the checklist (items with their slots and filed documents)
  function renderDocs() {
    const ucy = rulesOf(trip) === 'ucy';
    docs.innerHTML = CATEGORIES.map((c) => {
      const na = !!trip.na[c.key];
      const optional = isOptional(c, trip);
      const exp = trip.expenses[c.key] || {};
      const catFiles = files.filter((f) => f.category === c.key);
      const missing = na ? 0 : c.slots.filter((s) => !s.optional && !catFiles.some((f) => f.slot === s.key)).length;
      const stateTxt = na ? 'Not needed' : optional ? (catFiles.length ? `${catFiles.length} file${catFiles.length === 1 ? '' : 's'}` : 'Optional')
        : missing ? `${missing} missing` : 'Complete';
      const cur = exp.currency || 'EUR';
      const showExp = c.expense && !(c.key === 'hotel' && ucy);
      const cand = showExp ? docsTotal(c.key) : null;
      let expHint = '';
      if (exp.auto && exp.source) expHint = `Filled in from the ${esc(exp.source)}.`;
      else if (cand && !(Number(exp.amount) === cand.amount && cur === cand.currency)) {
        expHint = `Documents total ${money(cand.amount)} ${esc(cand.currency)} (${esc(cand.source)}). <button class="link-btn" data-act="use-total">Use it</button>`;
      }
      return `
      <div class="cat ${na ? 'is-na' : ''} ${optional ? 'is-optional' : ''} ${!na && !optional && !missing ? 'is-done' : ''}" data-cat="${c.key}">
        <div class="cat-head">
          <span class="cat-ico">${icon(c.icon)}</span>
          <div class="cat-title"><h3>${esc(c.title)}</h3><p class="muted">${esc(categoryHint(c, trip))}</p></div>
          <span class="cat-state">${!na && !optional && !missing ? icon('check') : ''}${esc(stateTxt)}</span>
          ${optional ? '' : `<label class="na"><input type="checkbox" data-na ${na ? 'checked' : ''}> Not needed</label>`}
        </div>
        ${na ? '' : `<div class="cat-body">
          ${showExp ? `
          <div class="exp">
            <label class="field"><span>Amount paid</span><input type="number" inputmode="decimal" min="0" step="0.01" data-exp="amount" value="${esc(exp.amount ?? '')}"></label>
            <label class="field"><span>Currency</span><select data-exp="currency">${currencyOptions(cur)}</select></label>
            <label class="field ${cur === 'EUR' ? 'hidden' : ''}" data-fxwrap><span>EUR per 1 ${esc(cur)}</span><input type="number" inputmode="decimal" min="0" step="0.00001" data-exp="eurRate" value="${exp.eurRate ? Number(exp.eurRate).toFixed(5) : ''}"></label>
            <label class="field exp-note"><span>Note</span><input data-exp="note" value="${esc(exp.note ?? '')}" placeholder="optional"></label>
            ${expHint ? `<p class="exp-hint muted">${expHint}</p>` : ''}
            ${c.key === 'hotel' ? '<p class="exp-hint hotel-hint" data-hotelhint></p>' : ''}
          </div>` : ''}
          ${c.slots.map((s) => {
            const list = catFiles.filter((f) => f.slot === s.key).sort((a, b) => (a.date || '9').localeCompare(b.date || '9') || byName(a, b));
            return `<div class="slot ${list.length ? 'has-files' : ''}" data-slot="${s.key}">
              <div class="slot-head">
                <h4>${esc(s.label)}${s.optional ? ' <span class="muted">(if any)</span>' : ''}</h4>
                <label class="btn btn-small btn-add">${icon('upload')} Add<input type="file" multiple accept="${ACCEPT}" data-upload class="sr"></label>
              </div>
              ${list.length ? `<ul class="docs">${list.map(docRow).join('')}</ul>` : `<p class="drop-hint">Nothing yet. File it from the documents above, or drop it here.</p>`}
            </div>`;
          }).join('')}
        </div>`}
      </div>`;
    }).join('');
    loadThumbs(docs);
  }

  const renderAllDocs = () => { renderInbox(); renderDocs(); };

  // --- thumbnails (generated once, stored with the document)
  const thumbQueue = [];
  let thumbBusy = false;
  async function loadThumbs(root) {
    for (const img of $$('img[data-thumb]:not([data-loaded])', root)) {
      img.dataset.loaded = '1';
      const rec = await db.getFile(img.dataset.thumb);
      const src = rec?.thumb || (isImgType(rec || {}) ? rec.blob : null);
      if (src) img.src = trackUrl(URL.createObjectURL(src));
    }
    // PDFs from older versions or imports have no thumbnail yet
    files.filter((f) => !f.hasThumb && !f.pending && !f.noThumb && /pdf$/i.test(f.type || f.name)).forEach((f) => { if (!thumbQueue.includes(f.id)) thumbQueue.push(f.id); });
    if (thumbBusy) return;
    thumbBusy = true;
    while (thumbQueue.length) {
      const id = thumbQueue.shift();
      const rec = await db.getFile(id);
      const t = rec ? await thumbnailOnly(rec) : null;
      const f = fileById(id);
      if (!f) continue;
      if (t) { await db.updateFile(id, { thumb: t }); f.hasThumb = true; refreshRow(id); }
      else f.noThumb = true;
    }
    thumbBusy = false;
  }

  // --- reading new documents one by one
  let reading = false;
  async function processPending() {
    if (reading) return;
    reading = true;
    try {
      for (let f = files.find((x) => x.pending); f; f = files.find((x) => x.pending)) {
        const rec = await db.getFile(f.id);
        if (!rec) { files = files.filter((x) => x.id !== f.id); continue; }
        let res;
        try { res = await analyze(rec, trip); } catch { res = { thumb: null, suggestion: classify({ name: rec.name }) }; }
        const sg = res.suggestion;
        const patch = {
          pending: false, suggestion: sg, thumb: res.thumb || rec.thumb || null,
          date: rec.date || sg.date || '', desc: rec.desc || sg.desc || '',
          ...((rec.category === INBOX ? sg.slot : rec.slot) === 'bank'
            ? { amount: rec.amount ?? sg.amount ?? null, currency: rec.currency || sg.currency || '' } : {}),
        };
        const meta = await db.updateFile(f.id, patch);
        Object.assign(f, meta, { hasThumb: !!patch.thumb });
        if (f.category === INBOX) {
          const head = inboxEl.querySelector('.inbox-head');
          if (head) { renderInboxHeadOnly(); refreshRow(f.id); } else renderInbox();
        } else refreshRow(f.id);
      }
    } finally {
      reading = false;
      renderInbox();
      await syncExpenses();
      renderDocs(); refresh();
    }
  }
  function renderInboxHeadOnly() {
    const inbox = files.filter((f) => f.category === INBOX);
    const ready = inbox.filter((f) => !f.pending && (f.choice || (f.suggestion?.category && f.suggestion?.slot)));
    const left = files.filter((f) => f.pending).length;
    const status = inboxEl.querySelector('.inbox-head [role="status"]');
    if (status) status.textContent = left ? `Reading ${left} document${left === 1 ? '' : 's'}…` : 'Check each suggestion, correct it if needed, then file it.';
    const btn = inboxEl.querySelector('[data-act="file-all"]');
    if (btn) { btn.disabled = !ready.length; btn.lastChild.textContent = ` File ${ready.length === inbox.length ? 'all' : ready.length} with a type`; }
  }

  async function addFiles(fileList, category = INBOX, slot = INBOX) {
    const added = await storeDocuments(trip.id, fileList, category, slot);
    if (!added.length) return;
    files.push(...added);
    renderAllDocs(); refresh();
    toast(category === INBOX ? `Added ${added.length} document${added.length === 1 ? '' : 's'} to sort` : `Added ${added.length} file${added.length === 1 ? '' : 's'} to ${CAT[category].title}`);
    processPending();
  }

  // --- amount paid per item = total of its bank receipts
  function docsTotal(catKey) {
    const bank = files.filter((f) => f.category === catKey && f.slot === 'bank' && Number(f.amount) > 0);
    if (!bank.length) return null;
    const cur = bank[0].currency || 'EUR';
    if (bank.some((f) => (f.currency || 'EUR') !== cur)) return null;
    return { amount: Math.round(bank.reduce((s, f) => s + Number(f.amount), 0) * 100) / 100, currency: cur, source: bank.length > 1 ? 'bank receipts' : 'bank receipt' };
  }

  async function applyTotal(catKey, cand, auto) {
    const exp = (trip.expenses[catKey] ||= {});
    Object.assign(exp, { amount: cand.amount, currency: cand.currency, auto, source: auto ? cand.source : undefined });
    if (cand.currency === 'EUR') exp.eurRate = null;
    else if (!exp.eurRate) { try { exp.eurRate = (await eurRate(cand.currency, trip.depart)).rate; } catch { /* entered by hand later */ } }
  }

  async function syncExpenses() {
    let touched = false;
    for (const c of CATEGORIES.filter((x) => x.expense && !trip.na[x.key])) {
      const exp = trip.expenses[c.key];
      const empty = !exp || exp.amount === '' || exp.amount === null || exp.amount === undefined;
      const cand = docsTotal(c.key);
      if (cand && (empty || exp.auto)) {
        if (!exp || exp.amount !== cand.amount || exp.currency !== cand.currency) { await applyTotal(c.key, cand, true); touched = true; }
      } else if (!cand && exp?.auto) {
        Object.assign(exp, { amount: '', auto: false, source: undefined }); touched = true;
      }
    }
    if (touched) changed();
  }

  async function fileDocs(ids) {
    for (const id of ids) {
      const f = fileById(id);
      const v = f.choice || `${f.suggestion?.category}:${f.suggestion?.slot}`;
      const [category, slot] = v.split(':');
      if (!CAT[category]) continue;
      Object.assign(f, await db.updateFile(id, { category, slot, choice: null }));
    }
    renderAllDocs();
    await syncExpenses();
    renderDocs(); refresh();
  }

  // --- events (shared by the tray and the checklist)
  const pendingPatch = new Map(), saveTimers = new Map();
  function scheduleSave(id) {
    clearTimeout(saveTimers.get(id));
    saveTimers.set(id, setTimeout(async () => {
      const patch = pendingPatch.get(id);
      pendingPatch.delete(id); saveTimers.delete(id);
      const f = fileById(id);
      if (!f || !patch) return;
      Object.assign(f, await db.updateFile(id, patch));
      await syncExpenses();
      const metaBtn = main.querySelector(`li[data-file="${id}"] .doc-meta`);
      if (metaBtn) {
        metaBtn.textContent = docMetaLine(f).join(', ') || (f.slot === 'bank' ? 'Add date, amount and description' : 'Add date and description');
      }
      if (f.category !== INBOX) renderExpHints();
      refresh();
    }, 400));
  }
  function renderExpHints() {
    // keep the checklist's amount fields in step without re-rendering rows being edited
    for (const catEl of $$('[data-cat]', docs)) {
      const ck = catEl.dataset.cat, exp = trip.expenses[ck];
      const amt = catEl.querySelector('[data-exp="amount"]');
      if (amt && amt !== document.activeElement && exp) amt.value = exp.amount ?? '';
    }
  }

  async function onChange(e) {
    const el = e.target;
    if (el.matches('[data-intake]')) { await addFiles(el.files); el.value = ''; return; }
    const li = el.closest('[data-file]');
    if (li && el.dataset.m === 'type') {
      const id = li.dataset.file, f = fileById(id);
      if (f.category === INBOX) {
        const bankNow = el.value.endsWith(':bank');
        const patch = { choice: el.value || null };
        if (bankNow && (f.amount === null || f.amount === undefined || f.amount === '') && f.suggestion?.amount) {
          Object.assign(patch, { amount: f.suggestion.amount, currency: f.currency || f.suggestion.currency || '' });
        }
        Object.assign(f, await db.updateFile(id, patch));
        li.querySelectorAll('.amt-field').forEach((x) => x.classList.toggle('hidden', !bankNow));
        if (patch.amount) li.querySelector('[data-m="amount"]').value = patch.amount;
        li.querySelector('[data-act="file"]').disabled = !el.value;
        renderInboxHeadOnly();
      } else {
        const [category, slot] = el.value.split(':');
        Object.assign(f, await db.updateFile(id, { category, slot }));
        renderDocs(); await syncExpenses(); renderDocs(); refresh();
        toast(`Moved to ${CAT[category].title}`);
      }
      return;
    }
    if (li && el.dataset.m === 'currency') { onMetaInput(e); return; }
    const catEl = el.closest('[data-cat]');
    if (!catEl) return;
    const ck = catEl.dataset.cat;
    if (el.matches('[data-upload]')) {
      await addFiles(el.files, ck, el.closest('[data-slot]').dataset.slot);
      el.value = '';
    } else if (el.matches('[data-na]')) {
      if (el.checked) trip.na[ck] = true; else delete trip.na[ck];
      renderDocs(); changed();
    } else if (el.matches('[data-exp="currency"]')) {
      const exp = (trip.expenses[ck] ||= {});
      exp.currency = el.value; exp.auto = false;
      exp.eurRate = el.value === 'EUR' ? null : exp.eurRate;
      const wrap = catEl.querySelector('[data-fxwrap]');
      wrap.classList.toggle('hidden', el.value === 'EUR');
      wrap.querySelector('span').textContent = `EUR per 1 ${el.value}`;
      if (el.value !== 'EUR') {
        try { const r = await eurRate(el.value, trip.depart); exp.eurRate = r.rate; wrap.querySelector('input').value = r.rate.toFixed(5); }
        catch { toast(`No exchange rate for ${el.value}. Enter it by hand.`, { error: true }); }
      }
      changed();
    }
  }

  function onMetaInput(e) {
    const el = e.target, li = el.closest('[data-file]');
    const k = el.dataset.m;
    if (!li || !k || k === 'type') return;
    const id = li.dataset.file;
    const v = k === 'amount' ? (el.value === '' ? null : Number(el.value)) : el.value;
    pendingPatch.set(id, { ...(pendingPatch.get(id) || {}), [k]: v });
    Object.assign(fileById(id), { [k]: v });
    scheduleSave(id);
  }

  for (const root of [docs, inboxEl, $('#intake')]) root.addEventListener('change', onChange);
  for (const root of [docs, inboxEl]) root.addEventListener('input', (e) => {
    if (e.target.dataset.m) return onMetaInput(e);
    const el = e.target;
    if (!el.dataset.exp || el.dataset.exp === 'currency') return;
    const ck = el.closest('[data-cat]').dataset.cat;
    const exp = (trip.expenses[ck] ||= { currency: 'EUR' });
    exp[el.dataset.exp] = el.dataset.exp === 'note' ? el.value : (el.value === '' ? '' : Number(el.value));
    if (el.dataset.exp === 'amount') { exp.auto = false; delete exp.source; }
    changed();
  });

  async function onClick(e) {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const id = b.closest('[data-file]')?.dataset.file;
    const act = b.dataset.act;
    if (act === 'view') viewFile(id);
    else if (act === 'toggle') {
      const fields = b.closest('.doc').querySelector('.doc-fields');
      const open = fields.classList.toggle('hidden') === false;
      b.setAttribute('aria-expanded', String(open));
      if (open) fields.querySelector('input[data-m="date"]').focus();
    } else if (act === 'file') {
      await fileDocs([id]);
      toast(`Filed under ${CAT[fileById(id).category].title}`);
    } else if (act === 'file-all') {
      const ids = files.filter((f) => f.category === INBOX && !f.pending && (f.choice || (f.suggestion?.category && f.suggestion?.slot))).map((f) => f.id);
      await fileDocs(ids);
      toast(`Filed ${ids.length} document${ids.length === 1 ? '' : 's'}`);
    } else if (act === 'use-total') {
      const ck = b.closest('[data-cat]').dataset.cat;
      await applyTotal(ck, docsTotal(ck), true);
      renderDocs(); changed();
    } else if (act === 'remove-file') {
      const f = fileById(id);
      dangerDialog({
        title: `Remove ${f.name}?`,
        body: `This deletes the file${f.category !== INBOX ? ` from ${esc(CAT[f.category]?.title || '')}` : ''} on this device.`,
        confirmLabel: 'Remove file',
        tripId: trip.id,
        onConfirm: async () => {
          await db.deleteFile(id);
          files = files.filter((x) => x.id !== id);
          renderAllDocs(); await syncExpenses(); renderDocs(); refresh();
          toast(`Removed ${f.name}`);
        },
      });
    }
  }
  docs.addEventListener('click', onClick);
  inboxEl.addEventListener('click', onClick);

  // drag & drop: onto the intake area (to sort) or onto a checklist slot (filed there)
  function dropTarget(e) { return e.target.closest('.slot, .intake'); }
  for (const root of [docs, $('#intake')]) {
    root.addEventListener('dragover', (e) => {
      const t = dropTarget(e);
      if (!t) return;
      e.preventDefault();
      $$('.is-over').forEach((s) => s !== t && s.classList.remove('is-over'));
      t.classList.add('is-over');
    });
    root.addEventListener('dragleave', (e) => { const t = dropTarget(e); if (t && !t.contains(e.relatedTarget)) t.classList.remove('is-over'); });
    root.addEventListener('drop', (e) => {
      const t = dropTarget(e);
      if (!t) return;
      e.preventDefault();
      t.classList.remove('is-over');
      if (t.classList.contains('intake')) addFiles(e.dataTransfer.files);
      else addFiles(e.dataTransfer.files, t.closest('[data-cat]').dataset.cat, t.dataset.slot);
    });
  }

  $('#printBtn').addEventListener('click', async () => {
    const all = await db.getFileMeta(trip.id);
    printHtml(summaryHtml(trip, all, state.schedules, state.splits));
  });
  $('#exportTrip').addEventListener('click', () => exportFlow([trip.id]));
  let building = false;
  async function makePackage(btn) {
    if (building) return null;
    building = true;
    const buttons = [$('#pkgDownload'), $('#pkgPrint')];
    buttons.forEach((b) => { b.disabled = true; });
    const t = toast('Building the claim package…', { timeout: 0 });
    try {
      const res = await buildPackage(trip, state.schedules, state.splits, {
        onProgress: (i, n) => { t.querySelector('span').textContent = `Building the claim package: document ${i} of ${n}…`; },
      });
      t.remove();
      const notes = [];
      const toSort = files.filter((f) => f.category === INBOX).length;
      const miss = missingSlots(trip, files).length;
      if (miss) notes.push(`${miss} document${miss === 1 ? ' is' : 's are'} missing`);
      if (toSort) notes.push(`${toSort} not sorted`);
      if (res.problems.length) notes.push(`${res.problems.length} file${res.problems.length === 1 ? '' : 's'} could not be placed in the PDF`);
      res.note = notes.length ? ` Note: ${notes.join(', ')}; the summary says so.` : '';
      return res;
    } catch (e) {
      t.remove();
      toast(`Could not build the claim package: ${e.message}`, { error: true, timeout: 9000 });
      return null;
    } finally {
      building = false;
      buttons.forEach((b) => { b.disabled = false; });
    }
  }
  const packageName = () => `claim-package_${trip.depart || 'undated'}_${slug(tripLabel(trip))}.pdf`;
  $('#pkgDownload').addEventListener('click', async () => {
    const res = await makePackage();
    if (!res) return;
    download(res.blob, packageName());
    toast(`Saved ${packageName()}: ${res.pages} pages, ${fmtSize(res.blob.size)}.${res.note}`, { timeout: 8000 });
  });
  $('#pkgPrint').addEventListener('click', async () => {
    const res = await makePackage();
    if (!res) return;
    const how = printPdf(res.blob);
    toast(how === 'tab' ? `The claim package opened in a new tab. Print it from there.${res.note}` : `Opening the print dialog (${res.pages} pages).${res.note}`, { timeout: 8000 });
  });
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

  renderAllDocs();
  refresh();
  processPending();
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
  st.hotel ||= { amount: '', currency: 'EUR', eurRate: null, none: false };
  st.rules ||= state.profile.rules || 'ucy';
  main.innerHTML = `
  <div class="page">
    <div class="page-head"><h1>Per diem calculator</h1></div>
    <p class="lede">Daily rate × (1 − reduction) × share × days. Under the UCY policy (228/2026) the overnight allowance is 60% of the daily rate, paid as a lump sum without receipts, and lunch and dinner are 20% each, less meals provided. With actual hotel costs, the hotel is paid at its cost up to the hotel share, and the shares follow your spreadsheet (change them in Settings).</p>
    <fieldset class="rules-toggle">
      <legend>How the stay is paid</legend>
      ${Object.values(RULES).map((r) => `<label class="rule-opt"><input type="radio" name="rules" value="${r.key}" ${st.rules === r.key ? 'checked' : ''}><span><b>${esc(r.label)}</b><span class="muted">${esc(r.help)}</span></span></label>`).join('')}
    </fieldset>
    <section class="block">
      <div class="grid grid-2">
        <label class="field"><span>Departure date</span><input type="date" data-c="depart" value="${esc(st.depart)}"></label>
        <label class="field"><span>Return date</span><input type="date" data-c="return" value="${esc(st.return)}"></label>
      </div>
      <p class="muted">The dates pick the rate schedule and the exchange-rate date, and set the number of nights.</p>
    </section>
    <section class="block ${st.rules === 'ucy' ? 'hidden' : ''}" id="calcHotel" aria-labelledby="h-chotel">
      <h2 id="h-chotel">Actual hotel cost</h2>
      <div class="grid grid-4">
        <label class="field"><span>Hotel cost paid</span><input type="number" inputmode="decimal" min="0" step="0.01" data-h="amount" value="${esc(st.hotel.amount ?? '')}" ${st.hotel.none ? 'disabled' : ''}></label>
        <label class="field"><span>Currency</span><select data-h="currency" ${st.hotel.none ? 'disabled' : ''}>${[...new Set([st.hotel.currency || 'EUR', ...COMMON_CURRENCIES])].map((c) => `<option ${c === (st.hotel.currency || 'EUR') ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
        <label class="field ${(st.hotel.currency || 'EUR') === 'EUR' ? 'hidden' : ''}" data-hfx><span>EUR per 1 ${esc(st.hotel.currency || 'EUR')}</span><input type="number" inputmode="decimal" min="0" step="0.00001" data-h="eurRate" value="${st.hotel.eurRate ? Number(st.hotel.eurRate).toFixed(5) : ''}"></label>
        <label class="na calc-none"><input type="checkbox" data-h="none" ${st.hotel.none ? 'checked' : ''}> No hotel cost</label>
      </div>
    </section>
    <section class="block"><div id="segs"></div></section>
    <div class="page-actions">
      <button class="btn btn-primary" id="saveAsTrip">${icon('plus')} Save as a new trip</button>
      <button class="btn btn-ghost" id="resetCalc">Clear calculator</button>
    </div>
  </div>`;
  const persist = debounce(() => db.setKV('calc', st), 300);
  const calcHotelActual = () => {
    const h = st.hotel;
    if (h.none) return { eur: 0, state: 'none' };
    if (h.amount === '' || h.amount === null || h.amount === undefined) return { eur: null, state: 'missing' };
    const e = expenseEur(h);
    return e === null ? { eur: null, state: 'no-rate' } : { eur: Math.round(e * 100) / 100, state: 'entered' };
  };
  const editor = mountSegments($('#segs'), {
    segments: st.segments, date: () => st.depart, onChange: () => persist(), rules: () => st.rules,
    hotelActual: calcHotelActual, hotelMissingText: 'Enter the actual hotel cost above to see what is reimbursed for the hotel.',
  });
  main.querySelector('.rules-toggle').addEventListener('change', (e) => {
    if (e.target.name !== 'rules') return;
    st.rules = e.target.value;
    $('#calcHotel').classList.toggle('hidden', st.rules === 'ucy');
    editor.render(); persist();
  });
  const hotelBox = $('#calcHotel');
  hotelBox.addEventListener('input', (e) => {
    const k = e.target.dataset.h;
    if (k !== 'amount' && k !== 'eurRate') return;
    st.hotel[k] = e.target.value === '' ? (k === 'amount' ? '' : null) : Number(e.target.value);
    editor.updateTotals(); persist();
  });
  hotelBox.addEventListener('change', async (e) => {
    const k = e.target.dataset.h;
    if (k === 'none') {
      st.hotel.none = e.target.checked;
      hotelBox.querySelectorAll('[data-h="amount"], [data-h="currency"]').forEach((x) => { x.disabled = st.hotel.none; });
    } else if (k === 'currency') {
      st.hotel.currency = e.target.value;
      const wrap = hotelBox.querySelector('[data-hfx]');
      wrap.classList.toggle('hidden', e.target.value === 'EUR');
      wrap.querySelector('span').textContent = `EUR per 1 ${e.target.value}`;
      st.hotel.eurRate = null;
      if (e.target.value !== 'EUR') {
        try { const r = await eurRate(e.target.value, st.depart); st.hotel.eurRate = r.rate; wrap.querySelector('input').value = r.rate.toFixed(5); }
        catch { toast(`No exchange rate for ${e.target.value}. Enter it by hand.`, { error: true }); }
      }
    } else return;
    editor.updateTotals(); persist();
  });
  main.querySelector('.block').addEventListener('input', (e) => {
    const k = e.target.dataset.c; if (!k) return;
    st[k] = e.target.value;
    if (st.segments.length === 1 && st.segments[0].nightsAuto !== false) st.segments[0].nights = nightsBetween(st.depart, st.return);
    editor.render(); if (k === 'depart') editor.refetchFx();
    persist();
  });
  $('#saveAsTrip').addEventListener('click', async () => {
    const t = freshTrip({ depart: st.depart, return: st.return, rules: st.rules, perDiem: { segments: structuredClone(st.segments) } });
    if (st.rules === 'ucy') { /* no hotel documents needed */ } else if (st.hotel.none) t.na.hotel = true;
    else if (st.hotel.amount !== '' && st.hotel.amount !== null) t.expenses.hotel = { amount: st.hotel.amount, currency: st.hotel.currency || 'EUR', eurRate: st.hotel.eurRate || null };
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

    <section class="block" aria-labelledby="h-profile">
      <h2 id="h-profile">Your details for the UCY form</h2>
      <p class="muted">New trips start with these. Each trip can still be changed under Trip details.</p>
      <form id="profileForm" class="grid grid-2">
        <label class="field span-2"><span>Τμήμα / Οντότητα <span class="muted">(entity)</span></span><select name="entity">
          <option value="">Choose…</option>${ENTITIES.map((e) => `<option ${e === state.profile.entity ? 'selected' : ''}>${esc(e)}</option>`).join('')}</select></label>
        <label class="field"><span>Τμήμα <span class="muted">(department code)</span></span><input name="department" value="${esc(state.profile.department || '')}" placeholder="e.g. ΗΜΜΥ"></label>
        <label class="field"><span>Άρθρο <span class="muted">(budget article for new trips)</span></span><input name="article" list="articlesS" value="${esc(defaultArticle())}"><datalist id="articlesS"><option value="${KIOS_ARTICLE}"></option></datalist></label>
        <label class="field"><span>New trips are paid by</span><select name="rules">${Object.values(RULES).map((r) => `<option value="${r.key}" ${state.profile.rules === r.key ? 'selected' : ''}>${esc(r.label)}</option>`).join('')}</select></label>
        <div class="span-2 page-actions"><button class="btn btn-primary" type="submit">Save details</button>
          <a class="btn btn-ghost" href="${esc(LINKS.single)}" target="_blank" rel="noopener">${icon('link')} The UCY form</a></div>
      </form>
    </section>

    <section class="block" aria-labelledby="h-sched">
      <h2 id="h-sched">Rate schedules</h2>
      <p class="muted">The app picks the schedule whose validity covers the trip's departure date. If none does, it uses the newest one and shows a warning.</p>
      <ul class="sched-list">${state.schedules.map((s) => `
        <li>
          <div><b>${esc(s.title)}</b><br><span class="muted">Valid ${fmtDate(s.validFrom)} to ${fmtDate(s.validTo)}, ${s.countries.length} countries${s.bundled ? ', included with the app' : ', imported'}${s.corrections?.length || s.fixes?.length ? `, ${(s.corrections || s.fixes).length} corrections to the open data` : ''}</span>
          ${s.source ? `<br><span class="muted">${esc(s.source)}${s.url && /\.gov\.cy\/mof/.test(s.url) ? `, <a href="${esc(s.url)}" target="_blank" rel="noopener">circular</a>` : ''}${s.data?.dataset ? `, <a href="${esc(s.data.dataset)}" target="_blank" rel="noopener">open data</a>` : ''}</span>` : ''}
          ${(s.corrections || s.fixes)?.length ? `<details class="fixes"><summary>Corrections</summary><ul>${(s.corrections || s.fixes).map((f) => `<li>${esc(f)}</li>`).join('')}</ul></details>` : ''}</div>
          <div class="row-actions">
            <button class="btn btn-small" data-csv="${esc(s.id)}">${icon('download')} CSV</button>
            ${s.bundled ? '' : `<button class="btn btn-small btn-danger-outline" data-delsched="${esc(s.id)}">${icon('trash')} Remove</button>`}
          </div>
        </li>`).join('')}</ul>
      <details class="import-sched">
        <summary>Import a new schedule</summary>
        <p class="muted">When new rates are published (usually from 1 March), download the CSV from <a href="${esc(OFFICIAL_DATASET_URL)}" target="_blank" rel="noopener">data.gov.cy, “Πίνακας Επιδόματος Συντήρησης Εξωτερικού”</a> and import it here as it is. Either the yearly file or the all-years file works: the dates come from the file, and the app matches its spellings to the countries and cities you already use and corrects its known currency-code errors. You can also edit a CSV downloaded above and import it with its validity dates.</p>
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
      <h2 id="h-split">How the daily rate is split for actual hotel costs</h2>
      <p class="muted">Used only for trips paid at actual hotel cost. Under the UCY policy the shares are fixed: overnight 60%, lunch 20%, dinner 20%.</p>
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
      ${installOffered() ? `<button class="btn" data-install>${icon('phone')} Install on this device or your phone</button>` : '<p class="muted">Installed: you are using the app version.</p>'}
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
      const res = await importScheduleCsv(text, { title: fd.get('title'), validFrom: fd.get('validFrom'), validTo: fd.get('validTo') }, known);
      state.schedules = await loadSchedules(true);
      const list = res.schedules;
      toast(list.length === 1 ? `Imported ${list[0].title} with ${list[0].countries.length} countries${res.fixes.length ? ` (${res.fixes.length} corrections)` : ''}`
        : `Imported ${list.length} years of rates, ${list.at(-1).validFrom.slice(0, 4)} to ${list[0].validTo.slice(0, 4)}`, { timeout: 7000 });
      renderSettings();
    } catch (err) { toast(err.message, { error: true, timeout: 8000 }); }
  });
  $('#profileForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    state.profile = { entity: fd.get('entity') || '', department: (fd.get('department') || '').trim(), article: (fd.get('article') || '').trim(), rules: fd.get('rules') || 'ucy' };
    await db.setKV('profile', state.profile);
    toast('Details saved. New trips will use them.');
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
  $$('[data-install]').forEach((b) => b.addEventListener('click', installDialog));
  $('#wipe').addEventListener('click', async () => {
    const files = await db.getAllFiles();
    dangerDialog({
      title: 'Delete all data?',
      body: `This removes all ${trips.length} trip${trips.length === 1 ? '' : 's'}, ${files.length} document${files.length === 1 ? '' : 's'}, imported rate schedules and settings from this device.`,
      confirmLabel: 'Delete everything',
      onConfirm: async () => {
        await db.clearAll();
        localStorage.removeItem('perdiem-fx-cache-v1');
        state.splits = DEFAULT_SPLITS; state.profile = DEFAULT_PROFILE; invalidateSchedules(); state.schedules = await loadSchedules(true);
        toast('All data deleted');
        location.hash = '#/';
      },
    });
  });
}

// ---------------------------------------------------------------- install
async function installDialog() {
  const d = device();
  const url = appUrl();
  let here = '';
  if (isStandalone()) {
    here = '<p>The app is already installed on this device.</p>';
  } else if (d.canPrompt) {
    here = `<p>Install Per diem &amp; claims on this ${d.mobile ? 'phone' : 'computer'}. It opens from ${d.mobile ? 'the home screen' : 'the dock, taskbar or start menu'} in its own window and works offline.</p>
      <p><button class="btn btn-primary" data-act="native">${icon('download')} Install now</button></p>`;
  } else if (d.ios) {
    here = `<ol class="steps">
        <li>Tap the Share button ${icon('share', 'inline-ico')} ${d.browser === 'safari' ? 'in Safari’s toolbar (at the bottom on iPhone, at the top on iPad).' : 'in the address bar or the browser’s menu.'}</li>
        <li>Scroll down the list and tap <b>Add to Home Screen</b>.</li>
        <li>Tap <b>Add</b>. The app appears on your home screen and works offline.</li>
      </ol>
      ${d.browser === 'safari' ? '' : '<p class="muted">If Add to Home Screen is not in the list, open this page in Safari and try again.</p>'}`;
  } else if (d.android) {
    here = `<ol class="steps">
        <li>Open the browser menu ${icon('dots', 'inline-ico')} (top right, or bottom right in Samsung Internet).</li>
        <li>Tap <b>Install app</b> or <b>Add to Home screen</b>.</li>
        <li>Confirm. The app appears on your home screen and works offline.</li>
      </ol>`;
  } else if (d.browser === 'safari') {
    here = '<p>To install it on this Mac, choose <b>File → Add to Dock</b> in Safari.</p>';
  } else if (d.browser === 'firefox') {
    here = '<p>Firefox cannot install web apps on a computer. Open this page in Chrome or Edge to install it here, or install it on your phone.</p>';
  } else {
    here = '<p>Use the install button in the address bar, or the browser menu’s <b>Install</b> option, to add it to this computer.</p>';
  }
  const phone = d.mobile ? '' : `
    <div class="install-phone">
      <div class="qr-box" data-qr><span class="muted">Making QR code…</span></div>
      <div>
        <h3>On your phone</h3>
        <p>Point the phone’s camera at this code to open the app, then choose <b>Install</b> (Android) or <b>Share → Add to Home Screen</b> (iPhone).</p>
        <p class="muted install-url">${esc(url)}</p>
        <button class="btn btn-small" data-act="copy">Copy link</button>
      </div>
    </div>`;
  const { dlg } = openDialog(`
    <h2>Install the app</h2>
    ${phone ? '<h3 class="install-sub">On this computer</h3>' : ''}
    ${here}
    ${phone}
    <div class="callout">${icon('file')}<p>Trips and documents stay on the device where you add them. To move a trip between your phone and computer, use <b>Export trip as ZIP</b> on one and <b>Import ZIP</b> on the other.</p></div>
    <div class="dlg-actions"><button class="btn btn-ghost" data-act="cancel">Close</button></div>`, {
    wide: false,
    onAction: async (act, b, close) => {
      if (act === 'native') {
        const outcome = await promptInstall();
        if (outcome === 'accepted') { close(); toast('Installing the app…'); }
        else if (outcome === 'unavailable') toast('This browser is not offering to install right now. Use its menu instead.', { error: true });
      } else if (act === 'copy') {
        try { await navigator.clipboard.writeText(url); b.textContent = 'Link copied'; } catch { b.textContent = 'Copy failed'; }
      }
    },
  });
  const box = dlg.querySelector('[data-qr]');
  if (box) { try { box.innerHTML = await qrSvg(url); } catch { box.innerHTML = '<span class="muted">QR code unavailable offline.</span>'; } }
}
onInstallChange(() => { if (!location.hash || location.hash === '#/' || location.hash === '#/settings') route(); });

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
