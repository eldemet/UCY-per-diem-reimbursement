// ZIP backup and restore. Uses the vendored JSZip (window.JSZip).
import * as db from './db.js';
import { CATEGORIES, CAT, INBOX, typeLabel, migrateSlot } from './categories.js';
import { newTrip, slug, tripLabel, computeTrip } from './trip.js';
import { summaryHtml } from './summary.js';

const FORMAT = 1;
const STORE_TYPES = /^(application\/pdf|image\/(jpeg|png|webp|gif|heic|heif))$/;

function safeName(name) {
  return (name || 'file').replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 120) || 'file';
}

function uniquePath(used, path) {
  if (!used.has(path)) { used.add(path); return path; }
  const dot = path.lastIndexOf('.');
  const base = dot > path.lastIndexOf('/') ? path.slice(0, dot) : path;
  const ext = dot > path.lastIndexOf('/') ? path.slice(dot) : '';
  let i = 2;
  while (used.has(`${base} (${i})${ext}`)) i++;
  const p = `${base} (${i})${ext}`;
  used.add(p);
  return p;
}

const csvCell = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

/**
 * Build a ZIP of trips and their documents.
 * @param {{tripIds?: string[], schedules: object[], splits: object}} opts
 */
export async function exportZip({ tripIds = null, schedules, splits }) {
  const JSZip = window.JSZip;
  const zip = new JSZip();
  let trips = await db.getTrips();
  if (tripIds) trips = trips.filter((t) => tripIds.includes(t.id));
  trips.sort((a, b) => (a.depart || '').localeCompare(b.depart || ''));

  const used = new Set();
  const fileMeta = [];
  const index = [['Trip', 'Departure', 'Return', 'Destination', 'Status', 'Meals EUR', 'Hotel EUR', 'Other expenses EUR', 'Total EUR', 'Documents', 'Folder']];
  const docIndex = [['Trip', 'Item', 'Document', 'File', 'Date', 'Amount', 'Currency', 'Description', 'Path']];

  for (const trip of trips) {
    const folder = `trips/${trip.depart || 'undated'}_${slug(tripLabel(trip))}_${trip.id.slice(0, 6)}/`;
    const files = await db.getFiles(trip.id);
    for (const f of files) {
      let path;
      if (f.category === INBOX || !CAT[f.category]) {
        path = uniquePath(used, `${folder}0-To-sort/${safeName(f.name)}`);
      } else {
        const ci = CATEGORIES.findIndex((c) => c.key === f.category);
        const cat = CAT[f.category];
        const slotLabel = cat.slots.find((s) => s.key === f.slot)?.label || f.slot;
        path = uniquePath(used, `${folder}${ci + 1}-${slug(cat.title)}/${slug(slotLabel)}/${safeName(f.name)}`);
      }
      zip.file(path, f.blob, { compression: STORE_TYPES.test(f.type) ? 'STORE' : 'DEFLATE', date: new Date(f.addedAt || Date.now()) });
      const { blob, thumb, hasThumb, ...meta } = f;
      fileMeta.push({ ...meta, path });
      docIndex.push([tripLabel(trip), CAT[f.category]?.title || 'To sort', f.category === INBOX ? '' : typeLabel(`${f.category}:${f.slot}`),
        f.name, f.date || '', f.slot === 'bank' ? (f.amount ?? '') : '', f.slot === 'bank' && f.amount ? (f.currency || 'EUR') : '', f.desc || '', path]);
    }
    zip.file(`${folder}summary.html`, summaryHtml(trip, files, schedules, splits));
    const r = computeTrip(trip, schedules, splits);
    index.push([tripLabel(trip), trip.depart, trip.return, trip.destCity || trip.perDiem?.segments?.[0]?.country || '',
      trip.status, r.mealsEur ?? '', r.hotel.eur ?? '', r.expensesEur ?? '', r.grand ?? '', files.length, folder]);
  }

  const manifest = {
    app: 'perdiem-pwa',
    format: FORMAT,
    exportedAt: new Date().toISOString(),
    trips,
    files: fileMeta,
    schedules: tripIds ? [] : (await db.getSchedules()),
    settings: { splits },
  };
  zip.file('manifest.json', JSON.stringify(manifest, null, 1));
  zip.file('index.csv', '﻿' + index.map((r) => r.map(csvCell).join(',')).join('\r\n'));
  zip.file('documents.csv', '\uFEFF' + docIndex.map((r) => r.map(csvCell).join(',')).join('\r\n'));
  zip.file('README.txt',
    'Backup created by Per diem & claims.\r\n\r\n' +
    'Each trip has its own folder under trips/, with documents grouped by category and a printable summary.html.\r\n' +
    'index.csv lists every trip and documents.csv every document with its date, amount and description.\r\n' +
    'manifest.json lets the app restore everything: open the app and choose "Import ZIP".\r\n');
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
}

// ---- Import ---------------------------------------------------------------
const MIME = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic', heif: 'image/heif', tif: 'image/tiff', tiff: 'image/tiff' };
const IGNORE = /(^|\/)(__MACOSX|\.DS_Store|Thumbs\.db|desktop\.ini)(\/|$)|(^|\/)\._/i;

function parseDate(s) {
  let m = s.match(/(20\d{2})[-_. ]?(0[1-9]|1[0-2])[-_. ]?(0[1-9]|[12]\d|3[01])/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/\b(0?[1-9]|[12]\d|3[01])[-_.](0?[1-9]|1[0-2])[-_.](20\d{2})\b/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return '';
}

/**
 * Read a ZIP. Returns { kind: 'backup'|'folders', trips, files, schedules, settings }.
 * Files carry their Blob, ready to store.
 */
export async function readZip(file) {
  const JSZip = window.JSZip;
  const zip = await JSZip.loadAsync(file);
  const manifestEntry = zip.file('manifest.json') || zip.file(/(^|\/)manifest\.json$/)[0];

  if (manifestEntry) {
    const prefix = manifestEntry.name.slice(0, -'manifest.json'.length);
    const manifest = JSON.parse(await manifestEntry.async('string'));
    if (manifest.app !== 'perdiem-pwa') throw new Error('This ZIP has a manifest.json from another app.');
    const files = [];
    for (const meta of manifest.files || []) {
      const entry = zip.file(prefix + meta.path);
      if (!entry) continue;
      const data = await entry.async('arraybuffer');
      const { path, ...rest } = meta;
      files.push({ ...rest, blob: new Blob([data], { type: meta.type || 'application/octet-stream' }) });
    }
    return { kind: 'backup', trips: manifest.trips || [], files, schedules: manifest.schedules || [], settings: manifest.settings || {} };
  }

  // A plain ZIP of earlier claims: one trip per top-level folder, categories guessed from names.
  const entries = Object.values(zip.files).filter((e) => !e.dir && !IGNORE.test(e.name) && !/summary\.html$|index\.csv$/i.test(e.name));
  if (!entries.length) throw new Error('The ZIP has no documents in it.');
  let parts = entries.map((e) => e.name.split('/'));
  // Strip a single shared root folder
  while (parts.every((p) => p.length > 1 && p[0] === parts[0][0])) parts = parts.map((p) => p.slice(1));
  const zipBase = (file.name || 'Imported').replace(/\.zip$/i, '');
  const groups = new Map();
  entries.forEach((e, i) => {
    const p = parts[i];
    const group = p.length > 1 ? p[0] : zipBase;
    const rel = p.length > 1 ? p.slice(1).join('/') : p.join('/');
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push({ entry: e, rel });
  });

  const trips = [], files = [];
  for (const [name, list] of groups) {
    const date = parseDate(name) || parseDate(list.map((x) => x.rel).join(' '));
    const trip = newTrip({
      title: name.replace(/[_]+/g, ' ').replace(/^(\d{4}[-.]?\d{2}[-.]?\d{2}|\d{1,2}[-.]\d{1,2}[-.]\d{4})[\s-]*/, '').trim() || name,
      depart: date,
      return: date,
      notes: `Imported from ${file.name || 'ZIP'} on ${new Date().toLocaleDateString('en-GB')}.`,
      status: 'submitted',
    });
    trips.push(trip);
    for (const { entry, rel } of list) {
      const ext = (rel.split('.').pop() || '').toLowerCase();
      const data = await entry.async('arraybuffer');
      files.push({
        id: db.uid(), tripId: trip.id, category: INBOX, slot: INBOX,
        name: rel.split('/').pop(), type: MIME[ext] || 'application/octet-stream', size: data.byteLength,
        addedAt: (entry.date || new Date()).toISOString(), pending: true,
        blob: new Blob([data], { type: MIME[ext] || 'application/octet-stream' }),
      });
    }
  }
  return { kind: 'folders', trips, files, schedules: [], settings: {} };
}

/**
 * Store what readZip returned.
 * @param {'replace'|'skip'|'copy'} mode  what to do with trips whose id already exists
 */
export async function storeImport(data, mode = 'copy') {
  const existing = new Set((await db.getTrips()).map((t) => t.id));
  const idMap = new Map();
  let tripsAdded = 0, filesAdded = 0, skipped = 0;
  for (const t of data.trips) {
    let id = t.id;
    if (existing.has(t.id)) {
      if (mode === 'skip') { skipped++; continue; }
      if (mode === 'copy') { id = db.uid(); }
      if (mode === 'replace') await db.deleteTrip(t.id);
    }
    idMap.set(t.id, id);
    const copy = { ...t, id, title: mode === 'copy' && id !== t.id ? `${t.title || 'Trip'} (imported)` : t.title };
    await db.putTrip(copy);
    tripsAdded++;
  }
  for (const f of data.files) {
    const tripId = idMap.get(f.tripId);
    if (!tripId) continue;
    const id = tripId !== f.tripId ? db.uid() : (f.id || db.uid());
    await db.putFile({ ...f, id, tripId, ...(migrateSlot(f) || {}) });
    filesAdded++;
  }
  for (const s of data.schedules || []) await db.putSchedule(s);
  return { tripsAdded, filesAdded, skipped, tripIds: [...idMap.values()] };
}

export async function conflicts(data) {
  const existing = new Set((await db.getTrips()).map((t) => t.id));
  return data.trips.filter((t) => existing.has(t.id));
}

export function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
