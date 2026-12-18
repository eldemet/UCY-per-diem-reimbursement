// The claim package: one PDF with the claim summary followed by every document in checklist
// order, with page numbers. Built in the browser with pdf-lib, which loads on first use.
// Original PDFs are copied page by page (no quality loss); photos get their own A4 page.
import * as db from './db.js';
import { computeTrip, fmtDate, tripLabel, STATUSES, tripNights, hotelBasisText } from './trip.js';
import { CATEGORIES, CAT, missingSlots, typeLabel, isOptional } from './categories.js';
import { money, RULES } from './perdiem.js';
import { renderPdfPages } from './suggest.js';

export const A4 = [595.28, 841.89];
export const M = { left: 48, right: 48, top: 46, bottom: 54 };
export const COL = { ink: [0.102, 0.114, 0.129], muted: [0.29, 0.322, 0.361], line: [0.835, 0.851, 0.871], stub: [0.949, 0.953, 0.961], bad: [0.702, 0.149, 0.118] };

let libsPromise = null;
function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src; s.onload = resolve; s.onerror = () => reject(new Error(`Could not load ${src}`));
    document.head.appendChild(s);
  });
}
const fetchBytes = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Could not load ${url}`);
  return new Uint8Array(await r.arrayBuffer());
};
export function loadLibs() {
  if (!libsPromise) {
    libsPromise = (async () => {
      if (!window.PDFLib) await loadScript('vendor/pdf-lib/pdf-lib.min.js');
      if (!window.fontkit) await loadScript('vendor/pdf-lib/fontkit.umd.min.js');
      const [reg, bold] = await Promise.all([fetchBytes('fonts/pdf/SourceSans3-Regular.ttf'), fetchBytes('fonts/pdf/SourceSans3-Bold.ttf')]);
      const logos = (await Promise.all([
        fetchBytes('icons/brand/ucy.png').catch(() => null),
        fetchBytes('icons/brand/kios.png').catch(() => null),
      ])).filter(Boolean);
      return { PDFLib: window.PDFLib, fontkit: window.fontkit, fontBytes: { reg, bold }, logos };
    })().catch((e) => { libsPromise = null; throw e; });
  }
  return libsPromise;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const byDateName = (a, b) => (a.date || '9').localeCompare(b.date || '9') || collator.compare(a.name, b.name);
export const isPdf = (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name || '');
export const isImage = (f) => (f.type || '').startsWith('image/');

/** Documents in the order they appear in the package: checklist order, then anything not sorted. */
export function packageOrder(files) {
  const out = [];
  for (const c of CATEGORIES) {
    for (const s of c.slots) {
      files.filter((f) => f.category === c.key && f.slot === s.key).sort(byDateName)
        .forEach((f) => out.push({ f, label: typeLabel(`${c.key}:${s.key}`) }));
    }
  }
  files.filter((f) => !CAT[f.category]).sort((a, b) => collator.compare(a.name, b.name))
    .forEach((f) => out.push({ f, label: 'Not sorted' }));
  return out;
}

const docLine = (f) => [f.date ? fmtDate(f.date) : '', f.slot === 'bank' && Number(f.amount) > 0 ? `${money(Number(f.amount))} ${f.currency || 'EUR'}` : '', f.desc || '']
  .filter(Boolean).join(', ');

// ---------------------------------------------------------------- text layout
export class Writer {
  constructor(pdf, fonts, rgb) {
    this.pdf = pdf; this.f = fonts; this.rgb = rgb; this.pages = [];
    this.newPage();
  }
  get width() { return A4[0] - M.left - M.right; }
  newPage() { this.page = this.pdf.addPage(A4); this.pages.push(this.page); this.y = A4[1] - M.top; }
  ensure(h) { if (this.y - h < M.bottom) { this.newPage(); return true; } return false; }
  font(bold) { return bold ? this.f.bold : this.f.reg; }
  tw(t, size, bold) { return this.font(bold).widthOfTextAtSize(t, size); }
  color(c) { return this.rgb(...c); }

  wrap(text, size, bold, width) {
    const out = [];
    for (const para of String(text ?? '').split('\n')) {
      let line = '';
      for (const word of para.split(/\s+/).filter(Boolean)) {
        const cand = line ? `${line} ${word}` : word;
        if (this.tw(cand, size, bold) <= width) { line = cand; continue; }
        if (line) out.push(line);
        if (this.tw(word, size, bold) <= width) { line = word; continue; }
        let chunk = '';                       // a single word wider than the column
        for (const ch of word) {
          if (this.tw(chunk + ch, size, bold) > width && chunk) { out.push(chunk); chunk = ''; }
          chunk += ch;
        }
        line = chunk;
      }
      out.push(line);
    }
    return out.length ? out : [''];
  }
  text(t, x, y, { size = 10, bold = false, color = COL.ink } = {}) {
    if (t) this.page.drawText(t, { x, y, size, font: this.font(bold), color: this.color(color) });
  }
  para(t, { size = 10, bold = false, color = COL.ink, gap = 4, x = M.left, width = this.width } = {}) {
    const lh = size * 1.3;
    for (const line of this.wrap(t, size, bold, width)) {
      this.ensure(lh);
      this.y -= lh;
      this.text(line, x, this.y + size * 0.25, { size, bold, color });
    }
    this.y -= gap;
  }
  /** A clickable line that opens `url`. */
  link(label, url, { size = 10.5, bold = true, color = COL.ink } = {}) {
    const { PDFString } = window.PDFLib;
    const lh = size * 1.5;
    this.ensure(lh);
    this.y -= lh;
    const y = this.y + size * 0.25;
    this.text(label, M.left, y, { size, bold, color });
    const w = this.tw(label, size, bold);
    this.page.drawLine({ start: { x: M.left, y: y - 1.5 }, end: { x: M.left + w, y: y - 1.5 }, thickness: 0.7, color: this.color(color) });
    const annot = this.pdf.context.obj({
      Type: 'Annot', Subtype: 'Link', Rect: [M.left, y - 3, M.left + w, y + size], Border: [0, 0, 0],
      A: { Type: 'Action', S: 'URI', URI: PDFString.of(url) },
    });
    this.page.node.addAnnot(this.pdf.context.register(annot));
  }
  rule(thick = 0.6, color = COL.line, gapAfter = 0) {
    this.page.drawLine({ start: { x: M.left, y: this.y }, end: { x: A4[0] - M.right, y: this.y }, thickness: thick, color: this.color(color) });
    this.y -= gapAfter;
  }
  heading(t) {
    this.ensure(46);
    this.y -= 20;
    this.text(t, M.left, this.y, { size: 13, bold: true });
    this.y -= 6;
    this.rule(1.4, COL.ink, 2);
  }
  /**
   * cols: [{ title, w (fraction), align }]
   * rows: [{ cells: [...], bold, color, fill, span, head, topRule, size }]
   */
  table(cols, rows, { size = 9, repeatHeader = true } = {}) {
    const W = this.width, padX = 4, padY = 3.2;
    let x = M.left;
    const geo = cols.map((c) => { const g = { x, w: c.w * W, align: c.align || 'left' }; x += g.w; return g; });
    const headerRow = { cells: cols.map((c) => c.title), head: true };
    const drawRow = (row) => {
      const sz = row.size || (row.head ? size - 0.5 : size), lh = sz * 1.28;
      const bold = !!row.bold;
      const color = row.head ? COL.muted : row.color || COL.ink;
      let lines, h;
      if (row.span) {
        lines = [this.wrap(row.cells[0], sz, bold, W - padX * 2)];
        h = lines[0].length * lh + padY * 2;
      } else {
        lines = row.cells.map((cell, i) => this.wrap(cell ?? '', sz, bold, geo[i].w - padX * 2));
        h = Math.max(...lines.map((l) => l.length)) * lh + padY * 2;
      }
      return { sz, lh, bold, color, lines, h };
    };
    const paint = (row, m) => {
      const top = this.y;
      if (row.fill) this.page.drawRectangle({ x: M.left, y: top - m.h, width: W, height: m.h, color: this.color(row.fill) });
      if (row.topRule) this.page.drawLine({ start: { x: M.left, y: top }, end: { x: M.left + W, y: top }, thickness: 1.2, color: this.color(COL.ink) });
      const cellsGeo = row.span ? [{ x: M.left, w: W, align: 'left' }] : geo;
      m.lines.forEach((ls, i) => {
        const g = cellsGeo[i];
        const c = Array.isArray(row.colors) && row.colors[i] ? row.colors[i] : m.color;
        ls.forEach((line, k) => {
          const base = top - padY - (k + 1) * m.lh + m.sz * 0.28;
          const tx = g.align === 'right' ? g.x + g.w - padX - this.tw(line, m.sz, m.bold) : g.x + padX;
          this.text(line, tx, base, { size: m.sz, bold: m.bold, color: c });
        });
      });
      this.y = top - m.h;
      this.page.drawLine({ start: { x: M.left, y: this.y }, end: { x: M.left + W, y: this.y }, thickness: row.head ? 1.1 : 0.5, color: this.color(row.head ? COL.ink : COL.line) });
    };
    const hasHeader = cols.some((c) => c.title);
    if (hasHeader) { const m = drawRow(headerRow); this.ensure(m.h + 20); paint(headerRow, m); }
    for (const row of rows) {
      const m = drawRow(row);
      if (this.ensure(m.h) && hasHeader && repeatHeader) { const hm = drawRow(headerRow); paint(headerRow, hm); }
      paint(row, m);
    }
  }
}

// ---------------------------------------------------------------- the summary
function writeSummary(w, { trip, files, schedules, splits, pageOf, logos }) {
  const r = computeTrip(trip, schedules, splits);
  const status = STATUSES.find((s) => s.key === trip.status)?.label || '';

  // logos, top right
  if (logos.length) {
    const h = 32;
    const dims = logos.map((img) => ({ img, w: img.width * (h / img.height) }));
    let x = A4[0] - M.right - dims.reduce((s, d) => s + d.w, 0) - (dims.length - 1) * 16;
    for (const d of dims) { w.page.drawImage(d.img, { x, y: w.y - h, width: d.w, height: h }); x += d.w + 16; }
    w.y -= h + 10;
    w.rule(0.6, COL.line, 4);
  }
  w.para('Travel claim summary', { size: 9.5, color: COL.muted, gap: 0 });
  w.para(tripLabel(trip), { size: 19, bold: true, gap: 2 });
  const nights = tripNights(trip);
  const meta = [
    `${trip.origin || ''}${trip.destCode || trip.destCity ? ` → ${trip.destCode || trip.destCity}` : ''}`,
    trip.depart ? `${fmtDate(trip.depart)} – ${fmtDate(trip.return)}${nights ? ` (${nights} night${nights === 1 ? '' : 's'})` : ''}` : '',
    status,
  ].filter(Boolean).join(', ');
  w.para(meta, { size: 10.5, color: COL.muted, gap: 6 });
  const kv = [['Purpose', trip.purpose], ['Project / budget', trip.project], ['Notes', trip.notes]].filter(([, v]) => v);
  if (kv.length) w.table([{ w: 0.2 }, { w: 0.8 }], kv.map(([k, v]) => ({ cells: [k, v], colors: [COL.muted, COL.ink] })), { size: 10 });

  // per diem
  const ucy = r.rules === 'ucy';
  w.heading('Per diem');
  w.para(`${RULES[r.rules].label}: ${RULES[r.rules].help}`, { size: 9, color: COL.muted, gap: 2 });
  const pd = [];
  for (const { seg, rate, calc, eurRate, outOfRange } of r.perDiem.rows) {
    if (!rate) { pd.push({ span: true, cells: [`${seg.country || 'No destination'}: no rate selected`], fill: COL.stub, bold: true }); continue; }
    const fx = rate.iso === 'EUR' ? '' : `; EUR rate ${eurRate ? eurRate.toFixed(5) : 'missing'}${seg.fx?.source ? ` (${seg.fx.source}${seg.fx.date ? `, ${seg.fx.date}` : ''})` : ''}`;
    pd.push({ span: true, fill: COL.stub, bold: true,
      cells: [`${seg.country} – ${rate.location}: ${money(rate.amount)} ${rate.currency} per day${rate.custom ? ' (entered by hand)' : ''}${seg.reductionPct ? `, reduced by ${seg.reductionPct}%` : ''}; ${seg.nights} night(s), ${ucy ? `meals provided: ${Number(seg.provided?.lunch) || 0} lunch, ${Number(seg.provided?.dinner) || 0} dinner` : seg.breakfastIncluded ? 'breakfast included' : 'breakfast not included'}${fx}${outOfRange ? '. Trip dates fall outside the validity of this rate schedule.' : ''}`] });
    pd.push({ head: true, cells: ['Component', 'Share', 'Per day', 'Days', `Total (${rate.iso || rate.currency})`, 'EUR'] });
    for (const c of calc.components) {
      pd.push({ cells: [`${c.label}${c.cap ? ' (maximum)' : c.included ? '' : ' (not claimed)'}`, `${Math.round(c.share * 100)}%`, money(c.perDay), String(c.days), money(c.total), money(c.totalEur)], color: c.included && !c.cap ? COL.ink : COL.muted });
    }
    pd.push({ bold: true, cells: [ucy ? 'Per diem claimed for this stay' : 'Meals claimed for this stay', '', '', '', money(ucy ? calc.claimed : calc.mealsClaimed), money(ucy ? calc.claimedEur : calc.mealsClaimedEur)] });
  }
  if (ucy) pd.push({ bold: true, topRule: true, size: 10.5, cells: ['Overnight allowance (lump sum)', '', '', '', '', `${money(r.hotel.eur)} EUR`] });
  pd.push({ bold: true, topRule: !ucy, size: 10.5, cells: ['Meals (per diem)', '', '', '', '', `${money(r.mealsEur)} EUR`] });
  w.table([{ w: 0.34 }, { w: 0.1, align: 'right' }, { w: 0.13, align: 'right' }, { w: 0.09, align: 'right' }, { w: 0.17, align: 'right' }, { w: 0.17, align: 'right' }], pd, { repeatHeader: false });

  // hotel: actual cost, up to the hotel share of the per diem (not under the UCY lump sum)
  if (!ucy) {
    w.heading('Hotel');
    const hx = trip.expenses?.hotel;
    const src = r.hotel.actualState === 'entered' && hx ? ` (${money(Number(hx.amount))} ${hx.currency || 'EUR'}${hx.auto ? ', from bank receipts' : ''})` : '';
    w.table([{ w: 0.75 }, { w: 0.25, align: 'right' }], [
      { cells: ['Hotel allowance (maximum): hotel share of the per diem', `${money(r.hotel.allowanceEur)} EUR`] },
      { cells: [`Actual hotel cost${src}`, r.hotel.actualState === 'none' ? 'none' : `${money(r.hotel.actualEur)} EUR`] },
      { bold: true, topRule: true, size: 10.5, cells: [`Hotel reimbursed (${hotelBasisText(r.hotel)})`, `${money(r.hotel.eur)} EUR`] },
    ]);
  }

  // other expenses
  w.heading('Other expenses');
  const ex = r.expenses.map((e) => ({ cells: [`${e.category.title}${e.exp.note ? ` – ${e.exp.note}` : ''}${e.note ? ` (${e.note})` : e.exp.auto ? ' (from bank receipts)' : ''}`, `${money(Number(e.exp.amount))} ${e.exp.currency || 'EUR'}`, money(e.eur)] }));
  if (!ex.length) ex.push({ cells: ['No other expenses entered.', '', ''], color: COL.muted });
  ex.push({ bold: true, topRule: true, size: 10.5, cells: ['Other expenses', '', `${money(r.expensesEur)} EUR`] });
  w.table([{ title: 'Item', w: 0.58 }, { title: 'Amount', w: 0.21, align: 'right' }, { title: 'EUR', w: 0.21, align: 'right' }], ex);

  // total
  w.heading('Total claim');
  w.table([{ w: 0.7 }, { w: 0.3, align: 'right' }], [
    ...(ucy ? [{ cells: ['Overnight allowance (lump sum)', `${money(r.hotel.eur)} EUR`] }] : []),
    { cells: ['Meals (per diem)', `${money(r.mealsEur)} EUR`] },
    ...(ucy ? [] : [{ cells: ['Hotel', `${money(r.hotel.eur)} EUR`] }]),
    { cells: ['Other expenses', `${money(r.expensesEur)} EUR`] },
    { bold: true, size: 13, topRule: true, cells: ['Total claim', `${money(r.grand)} EUR`] },
  ]);

  // documents
  const missing = missingSlots(trip, files);
  w.heading(`Supporting documents${missing.length ? ` – ${missing.length} missing` : ' – complete'}`);
  const docs = [];
  for (const c of CATEGORIES) {
    if (trip.na?.[c.key]) { docs.push({ cells: [c.title, 'Not applicable', '', '', '', '', ''], colors: [COL.ink, COL.muted] }); continue; }
    let first = true;
    for (const s of c.slots) {
      const list = files.filter((f) => f.category === c.key && f.slot === s.key).sort(byDateName);
      if ((isOptional(c, trip) || s.optional) && !list.length) continue;
      const item = first ? c.title : ''; first = false;
      if (!list.length) { docs.push({ cells: [item, s.label, 'Missing', '', '', '', ''], colors: [COL.ink, COL.ink, COL.bad] }); continue; }
      list.forEach((f, i) => docs.push({ cells: [i === 0 ? item : '', i === 0 ? s.label : '', f.name, f.date ? fmtDate(f.date) : '',
        f.slot === 'bank' && Number(f.amount) > 0 ? `${money(Number(f.amount))} ${f.currency || 'EUR'}` : '', f.desc || '', pageOf(f.id)] }));
    }
  }
  const unsorted = files.filter((f) => !CAT[f.category]).sort((a, b) => collator.compare(a.name, b.name));
  unsorted.forEach((f, i) => docs.push({ cells: [i === 0 ? 'Not sorted' : '', '', f.name, f.date ? fmtDate(f.date) : '', '', f.desc || '', pageOf(f.id)], colors: [COL.bad] }));
  w.table([{ title: 'Item', w: 0.15 }, { title: 'Document', w: 0.13 }, { title: 'File', w: 0.2 }, { title: 'Date', w: 0.11 },
    { title: 'Amount', w: 0.12, align: 'right' }, { title: 'Description', w: 0.21 }, { title: 'Page', w: 0.08, align: 'right' }], docs, { size: 8.5 });

  const sched = r.perDiem.rows.find((x) => x.schedule)?.schedule;
  w.y -= 10;
  w.para(`Rates: ${sched ? `${sched.title} (${sched.validFrom} to ${sched.validTo}). ${sched.source || ''}` : 'none loaded'}. Generated ${new Date().toLocaleString('en-GB')} by Per diem & claims.`, { size: 8, color: COL.muted });
}

// ---------------------------------------------------------------- document pages
function caption(page, fonts, rgb, label, f, top) {
  const size = 10;
  page.drawText(label, { x: M.left, y: top - size, size, font: fonts.bold, color: rgb(...COL.ink) });
  const lw = fonts.bold.widthOfTextAtSize(label, size);
  page.drawText(`  ${f.name}`, { x: M.left + lw, y: top - size, size, font: fonts.reg, color: rgb(...COL.muted) });
  const line = docLine(f);
  if (line) page.drawText(line, { x: M.left, y: top - size - 13, size: 9, font: fonts.reg, color: rgb(...COL.muted) });
  return top - size - (line ? 22 : 9);
}

async function normalisedJpeg(blob, maxDim = 2400, quality = 0.88) {
  // Re-encode so phone photos are upright (EXIF orientation) and not needlessly large
  const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  const scale = Math.min(1, maxDim / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close?.();
  const out = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', quality));
  if (!out) throw new Error('image could not be converted');
  return { bytes: new Uint8Array(await out.arrayBuffer()), width: canvas.width, height: canvas.height };
}

export async function addImagePage(pdf, f, fonts, rgb, label, { maxDim = 2400, quality = 0.88 } = {}) {
  const img = await normalisedJpeg(f.blob, maxDim, quality);
  const landscape = img.width > img.height * 1.15;
  const size = landscape ? [A4[1], A4[0]] : A4;
  const page = pdf.addPage(size);
  const bottomOfCaption = caption(page, fonts, rgb, label, f, size[1] - M.top);
  const jpg = await pdf.embedJpg(img.bytes);
  const boxW = size[0] - M.left - M.right, boxH = bottomOfCaption - 10 - M.bottom + 20;
  const s = Math.min(boxW / img.width, boxH / img.height, 1.5);
  const w = img.width * s, h = img.height * s;
  page.drawImage(jpg, { x: M.left + (boxW - w) / 2, y: bottomOfCaption - 10 - h, width: w, height: h });
}

export function addNoticePage(pdf, f, fonts, rgb, label, message) {
  const page = pdf.addPage(A4);
  const y = caption(page, fonts, rgb, label, f, A4[1] - M.top);
  page.drawText(message, { x: M.left, y: y - 30, size: 11, font: fonts.reg, color: rgb(...COL.bad), maxWidth: A4[0] - M.left - M.right, lineHeight: 15 });
}

export async function addPdfPages(PDFLib, pdf, f, { scale = 2, quality, forceRaster = false } = {}) {
  const bytes = new Uint8Array(await f.blob.arrayBuffer());
  let src = null;
  try { src = await PDFLib.PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false }); } catch { src = null; }
  if (!forceRaster && src && !src.isEncrypted && src.getPageCount() > 0) {
    const pages = await pdf.copyPages(src, src.getPageIndices());
    pages.forEach((p) => pdf.addPage(p));
    return;
  }
  // Encrypted or unusual PDFs (or too large for a form upload): place an image of each page instead
  const imgs = await renderPdfPages(f.blob, scale, quality);
  for (const im of imgs) {
    const jpg = await pdf.embedJpg(new Uint8Array(await im.blob.arrayBuffer()));
    pdf.addPage([im.width, im.height]).drawImage(jpg, { x: 0, y: 0, width: im.width, height: im.height });
  }
}

/** "n / N" in the visual bottom-right corner of every page, whatever the page's rotation. */
export function stampPageNumbers(pdf, font, PDFLib) {
  const { rgb, degrees } = PDFLib;
  const pages = pdf.getPages(), n = pages.length, size = 7.5, m = 12;
  pages.forEach((page, i) => {
    const t = `${i + 1} / ${n}`;
    const tw = font.widthOfTextAtSize(t, size);
    const box = page.getCropBox ? page.getCropBox() : page.getMediaBox();
    const { x: bx, y: by, width: W, height: H } = box;
    const angle = ((page.getRotation().angle % 360) + 360) % 360;
    let x, y, rot;
    if (angle === 90) { x = bx + W - m; y = by + H - m - tw; rot = 90; }
    else if (angle === 180) { x = bx + m + tw; y = by + H - m; rot = 180; }
    else if (angle === 270) { x = bx + m; y = by + m + tw; rot = 270; }
    else { x = bx + W - m - tw; y = by + m; rot = 0; }
    const pad = 2.5;
    // white backing so the number stays legible on scans
    const rect = { 0: [x - pad, y - pad, tw + pad * 2, size + pad * 2], 90: [x + pad, y - pad, tw + pad * 2, size + pad * 2],
      180: [x + pad, y + pad, tw + pad * 2, size + pad * 2], 270: [x - pad, y + pad, tw + pad * 2, size + pad * 2] }[rot];
    page.drawRectangle({ x: rect[0], y: rect[1], width: rect[2], height: rect[3], rotate: degrees(rot), color: rgb(1, 1, 1), opacity: 0.85 });
    page.drawText(t, { x, y, size, font, color: rgb(...COL.muted), rotate: degrees(rot) });
  });
}

/**
 * @returns {Promise<{blob: Blob, pages: number, summaryPages: number, documents: number, problems: string[]}>}
 */
export async function buildPackage(trip, schedules, splits, { onProgress } = {}) {
  const { PDFLib, fontkit, fontBytes, logos: logoBytes } = await loadLibs();
  const { PDFDocument, rgb } = PDFLib;
  const files = await db.getFiles(trip.id);
  const meta = files.map(({ blob, thumb, ...m }) => m);
  const order = packageOrder(files);

  // 1. the documents, in a separate PDF so their page numbers are known before the summary is written
  const body = await PDFDocument.create();
  body.registerFontkit(fontkit);
  const bodyFonts = { reg: await body.embedFont(fontBytes.reg, { subset: true }), bold: await body.embedFont(fontBytes.bold, { subset: true }) };
  const ranges = new Map(), problems = [];
  for (let i = 0; i < order.length; i++) {
    const { f, label } = order[i];
    onProgress?.(i + 1, order.length, f.name);
    const start = body.getPageCount();
    try {
      if (isPdf(f)) await addPdfPages(PDFLib, body, f);
      else if (isImage(f)) await addImagePage(body, f, bodyFonts, rgb, label);
      else { addNoticePage(body, f, bodyFonts, rgb, label, 'This type of file cannot be placed in a PDF. It is included in the trip’s ZIP export.'); problems.push(f.name); }
    } catch (e) {
      while (body.getPageCount() > start) body.removePage(body.getPageCount() - 1);
      addNoticePage(body, f, bodyFonts, rgb, label, `This file could not be included (${e.message || 'unreadable'}). It is included in the trip’s ZIP export.`);
      problems.push(f.name);
    }
    ranges.set(f.id, [start + 1, body.getPageCount()]);
  }

  // 2. the summary; written again if its own length shifts the document page numbers
  let out, fonts, summaryPages = 1;
  for (let pass = 0; pass < 4; pass++) {
    out = await PDFDocument.create();
    out.registerFontkit(fontkit);
    fonts = { reg: await out.embedFont(fontBytes.reg, { subset: true }), bold: await out.embedFont(fontBytes.bold, { subset: true }) };
    const logos = [];
    for (const b of logoBytes) { try { logos.push(await out.embedPng(b)); } catch { /* skip */ } }
    const offset = summaryPages;
    const pageOf = (id) => { const r = ranges.get(id); if (!r) return ''; const a = r[0] + offset, b = r[1] + offset; return a === b ? `${a}` : `${a}–${b}`; };
    const w = new Writer(out, fonts, rgb);
    writeSummary(w, { trip, files: meta, schedules, splits, pageOf, logos });
    if (out.getPageCount() === summaryPages) break;
    summaryPages = out.getPageCount();
  }

  // 3. append the documents and number every page
  if (body.getPageCount()) {
    const copied = await out.copyPages(body, body.getPageIndices());
    copied.forEach((p) => out.addPage(p));
  }
  stampPageNumbers(out, fonts.reg, PDFLib);
  out.setTitle(`Claim package – ${tripLabel(trip)}`);
  out.setSubject(`Travel claim${trip.depart ? `, ${trip.depart} to ${trip.return}` : ''}`);
  out.setCreator('Per diem & claims');
  out.setCreationDate(new Date());
  const bytes = await out.save();
  return { blob: new Blob([bytes], { type: 'application/pdf' }), pages: out.getPageCount(), summaryPages, documents: order.length, problems };
}

/** Print a PDF: through a hidden frame where the browser allows it, otherwise in a new tab. */
export function printPdf(blob) {
  const url = URL.createObjectURL(blob);
  const ua = navigator.userAgent;
  const appleWebKit = /iPad|iPhone|iPod/.test(ua) || (/Safari\//.test(ua) && !/Chrome|Chromium|Edg\//.test(ua));
  if (appleWebKit) { window.open(url, '_blank'); return 'tab'; }
  const frame = document.createElement('iframe');
  frame.className = 'print-frame';
  frame.setAttribute('aria-hidden', 'true');
  frame.src = url;
  frame.onload = () => setTimeout(() => {
    try { frame.contentWindow.focus(); frame.contentWindow.print(); }
    catch { window.open(url, '_blank'); }
  }, 250);
  document.body.appendChild(frame);
  setTimeout(() => { frame.remove(); URL.revokeObjectURL(url); }, 15 * 60e3);
  return 'frame';
}
