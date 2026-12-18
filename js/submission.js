// The pack for the UCY electronic forms: one PDF per attachment (Επισυναπτόμενο 1–8), each under
// the form's 10 MB limit (split into parts when needed), plus a sheet with the answers to every
// question, as PDF and as text. Built in the browser with pdf-lib, like the claim package.
import * as db from './db.js';
import { loadLibs, addPdfPages, addImagePage, addNoticePage, Writer, COL, A4, M, isPdf, isImage } from './package.js';
import { formsFor, attachmentPlan, formAnswers, answersText, leftOut, euro, prefillUrl } from './ucyform.js';
import { computeTrip, tripLabel, fmtDate, slug, rulesOf, eventWindow } from './trip.js';
import { missingSlots, INBOX } from './categories.js';
import { money } from './perdiem.js';

const MB = 1024 * 1024;
const LIMIT = 9.5 * MB;                  // stay clear of the forms' 10 MB per file

const fmtMB = (b) => (b >= MB ? `${(b / MB).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
/** File names: letters, digits, spaces and . _ - only. */
const safe = (s) => String(s).normalize('NFC').replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim();

export function attachmentFileName(a, part = 0, parts = 1) {
  return `${safe(`Επισυναπτόμενο ${a.n} - ${a.file}${parts > 1 ? ` - μέρος ${part + 1} από ${parts}` : ''}`)}.pdf`;
}

async function newDoc(libs) {
  const pdf = await libs.PDFLib.PDFDocument.create();
  pdf.registerFontkit(libs.fontkit);
  return pdf;
}

/** One document on its own, as PDF bytes; shrinks scans and photos if it is over the limit. */
async function documentPdf(libs, f, label) {
  const { PDFLib } = libs;
  const attempt = async (opts) => {
    const pdf = await newDoc(libs);
    let problem = '';
    try {
      if (isPdf(f)) await addPdfPages(PDFLib, pdf, f, opts.pdf);
      else if (isImage(f)) {
        const fonts = { reg: await pdf.embedFont(libs.fontBytes.reg, { subset: true }), bold: await pdf.embedFont(libs.fontBytes.bold, { subset: true }) };
        await addImagePage(pdf, f, fonts, PDFLib.rgb, label, opts.img);
      } else throw new Error('this type of file cannot be placed in a PDF');
    } catch (e) {
      while (pdf.getPageCount()) pdf.removePage(0);
      const fonts = { reg: await pdf.embedFont(libs.fontBytes.reg, { subset: true }), bold: await pdf.embedFont(libs.fontBytes.bold, { subset: true }) };
      addNoticePage(pdf, f, fonts, PDFLib.rgb, label, `This file could not be included (${e.message || 'unreadable'}). Attach the original instead.`);
      problem = e.message || 'unreadable';
    }
    return { bytes: await pdf.save(), pages: pdf.getPageCount(), problem };
  };
  let out = await attempt({});
  if (out.bytes.length > LIMIT && !out.problem) {
    // Too big for the form: re-encode (PDF pages become images at a lower resolution)
    const smaller = await attempt({ pdf: { forceRaster: true, scale: 1.4, quality: 0.72 }, img: { maxDim: 1700, quality: 0.75 } });
    if (smaller.bytes.length < out.bytes.length) out = { ...smaller, shrunk: true };
  }
  return out;
}

/**
 * Build the PDF(s) for one attachment.
 * @returns {Promise<{ n, title, file, max, docs, parts: {name, blob, pages, size}[], warnings: string[] }>}
 */
export async function buildAttachment(libs, a, blobs, { onDoc } = {}) {
  const pieces = [];
  for (const d of a.docs) {
    onDoc?.(d);
    const full = blobs.get(d.f.id);
    if (!full) continue;
    pieces.push({ d, ...(await documentPdf(libs, full, d.label)) });
  }
  // group in order, each group under the limit
  const groups = [];
  let cur = [], size = 0;
  for (const p of pieces) {
    if (cur.length && size + p.bytes.length > LIMIT) { groups.push(cur); cur = []; size = 0; }
    cur.push(p); size += p.bytes.length;
  }
  if (cur.length) groups.push(cur);

  const parts = [];
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    let bytes, pages;
    if (g.length === 1) ({ bytes, pages } = g[0]);
    else {
      const out = await newDoc(libs);
      for (const p of g) {
        const src = await libs.PDFLib.PDFDocument.load(p.bytes);
        (await out.copyPages(src, src.getPageIndices())).forEach((pg) => out.addPage(pg));
      }
      out.setTitle(`Επισυναπτόμενο ${a.n} – ${a.title}`);
      bytes = await out.save(); pages = out.getPageCount();
    }
    parts.push({ name: attachmentFileName(a, i, groups.length), blob: new Blob([bytes], { type: 'application/pdf' }), pages, size: bytes.length,
      docs: g.map((p) => p.d) });
  }
  const warnings = [];
  if (parts.length > a.max) warnings.push(`${parts.length} files, but the form takes at most ${a.max} for this attachment`);
  parts.filter((p) => p.size > 10 * MB).forEach((p) => warnings.push(`${p.name} is ${fmtMB(p.size)}, over the form's 10 MB limit`));
  pieces.filter((p) => p.problem).forEach((p) => warnings.push(`${p.d.f.name} could not be included (${p.problem})`));
  pieces.filter((p) => p.shrunk).forEach((p) => warnings.push(`${p.d.f.name} was reduced in size to fit the limit`));
  return { ...a, parts, warnings };
}

// ---------------------------------------------------------------- the answers sheet
function writeAnswers(w, { trip, form, answers, built, computed, files }) {
  w.para('Πανεπιστήμιο Κύπρου – στοιχεία για την ηλεκτρονική φόρμα', { size: 9.5, color: COL.muted, gap: 0 });
  w.para(form.title, { size: 17, bold: true, gap: 2 });
  w.para(`${tripLabel(trip)}${trip.depart ? `, ${fmtDate(trip.depart)} – ${fmtDate(trip.return)}` : ''}`, { size: 10.5, color: COL.muted, gap: 2 });
  w.para(`Φόρμα: ${form.link}`, { size: 8.5, color: COL.muted, gap: 6 });

  w.heading('Απαντήσεις');
  w.table([{ title: 'Αρ.', w: 0.06 }, { title: 'Ερώτηση', w: 0.42 }, { title: 'Απάντηση', w: 0.52 }],
    answers.map((x) => ({ cells: [x.n, x.q, (x.a || (x.required ? 'ΛΕΙΠΕΙ' : '—')) + (x.note ? '\n(εκτός λίστας της φόρμας: επιλέξτε την πλησιέστερη επιλογή· το όνομα μπαίνει στα σχόλια)' : '')], colors: [COL.muted, COL.muted, x.missing ? COL.bad : COL.ink] })), { size: 9 });

  w.heading('Επισυναπτόμενα');
  const rows = [];
  for (const a of built) {
    const files = a.parts.length ? a.parts.map((p) => `${p.name} (${p.pages} σελ., ${fmtMB(p.size)})`).join('\n') : (a.required ? 'ΛΕΙΠΕΙ' : '—');
    const what = a.docs.length ? `${a.docs.length} έγγραφ${a.docs.length === 1 ? 'ο' : 'α'}: ${[...new Set(a.docs.map((d) => d.label))].join('; ')}` : '';
    rows.push({ cells: [String(a.n), a.title, what, files], colors: [COL.muted, COL.ink, COL.muted, a.parts.length ? COL.ink : (a.required ? COL.bad : COL.muted)] });
    a.warnings.forEach((m) => rows.push({ span: true, cells: [`Επισυναπτόμενο ${a.n}: ${m}`], color: COL.bad, size: 8.5 }));
  }
  w.table([{ title: 'Αρ.', w: 0.06 }, { title: 'Επισυναπτόμενο', w: 0.3 }, { title: 'Περιέχει', w: 0.26 }, { title: 'Αρχείο', w: 0.38 }], rows, { size: 8.5 });

  const missing = missingSlots(trip, files);
  const unsorted = files.filter((f) => f.category === INBOX).length;
  if (missing.length || unsorted) {
    w.heading('Εκκρεμότητες');
    missing.forEach((m) => w.para(`Λείπει: ${m.category.title} – ${m.slot.label}`, { size: 9.5, color: COL.bad, gap: 1 }));
    if (unsorted) w.para(`${unsorted} έγγραφα δεν έχουν ταξινομηθεί και δεν περιλαμβάνονται.`, { size: 9.5, color: COL.bad, gap: 1 });
  }

  // indicative amounts, so the office can compare
  w.heading('Ενδεικτικός υπολογισμός');
  const r = computed;
  const ucy = rulesOf(trip) === 'ucy';
  const lines = [
    [ucy ? 'Επίδομα διανυκτέρευσης (60%, κατ’ αποκοπή)' : 'Διαμονή (πραγματικό κόστος, μέχρι το όριο)', euro(r.hotel.eur)],
    ['Επίδομα γευμάτων (γεύμα/δείπνο 20%)', euro(r.mealsEur)],
    ...r.expenses.map((e) => [`${GREEK_ITEM[e.category.key] || e.category.title}${e.note && !e.lump ? ` (${e.note})` : ''}`, euro(e.eur)]),
  ];
  w.table([{ w: 0.75 }, { w: 0.25, align: 'right' }], [
    ...lines.map(([k, v]) => ({ cells: [k, v] })),
    { bold: true, topRule: true, size: 10.5, cells: ['Σύνολο (ενδεικτικά)', euro(r.grand)] },
  ], { size: 9.5 });
  const ev = eventWindow(trip);
  if (ev && (ev.early || ev.late)) w.para(`Σημείωση: το ταξίδι ξεκινά ή τελειώνει εκτός της περιόδου από την προηγούμενη μέχρι την επόμενη ημέρα της εκδήλωσης (${fmtDate(ev.from)} – ${fmtDate(ev.until)}).`, { size: 9, color: COL.bad });
  w.y -= 6;
  w.para(`Ο τελικός υπολογισμός γίνεται από την Υπηρεσία βάσει της Ε.Δ.ΥΠ.ΑΡ. 228/2026. Ετοιμάστηκε ${new Date().toLocaleString('el-GR')} με το Per diem & claims.`, { size: 8, color: COL.muted });

  // the way to the form, last
  w.heading('Υποβολή');
  w.para('Ανοίξτε τη φόρμα με τον λογαριασμό του Πανεπιστημίου, επικολλήστε τις απαντήσεις και ανεβάστε τα αρχεία «Επισυναπτόμενο».', { size: 9.5, gap: 2 });
  w.link(`Μετάβαση στη φόρμα: ${form.title}`, prefillUrl(form, answers));
  w.para(form.link, { size: 7.5, color: COL.muted, gap: 0 });
}

const GREEK_ITEM = {
  car: 'Ιδιωτικό όχημα προς/από αεροδρόμιο (€15 + €15)', tickets: 'Αεροπορικό εισιτήριο', parking: 'Στάθμευση (Κύπρος)',
  cyTransport: 'Μεταφορικά (Κύπρος)', toDest: 'Μεταφορικά εξωτερικού – από αεροδρόμιο', toAirport: 'Μεταφορικά εξωτερικού – προς αεροδρόμιο',
  otherCity: 'Μετάβαση σε άλλη πόλη', registration: 'Τέλη εγγραφής', other: 'Άλλα έξοδα',
};

async function answersPdf(libs, ctx) {
  const pdf = await newDoc(libs);
  const fonts = { reg: await pdf.embedFont(libs.fontBytes.reg, { subset: true }), bold: await pdf.embedFont(libs.fontBytes.bold, { subset: true }) };
  const w = new Writer(pdf, fonts, libs.PDFLib.rgb);
  // logos, top right, as on the claim summary
  const logos = [];
  for (const b of libs.logos) { try { logos.push(await pdf.embedPng(b)); } catch { /* skip */ } }
  if (logos.length) {
    const h = 28;
    let x = A4[0] - M.right - logos.reduce((s, img) => s + img.width * (h / img.height), 0) - (logos.length - 1) * 14;
    for (const img of logos) { const wd = img.width * (h / img.height); w.page.drawImage(img, { x, y: w.y - h, width: wd, height: h }); x += wd + 14; }
    w.y -= h + 8;
  }
  writeAnswers(w, ctx);
  pdf.setTitle(`${ctx.form.title} – ${tripLabel(ctx.trip)}`);
  pdf.setCreator('Per diem & claims');
  return new Blob([await pdf.save()], { type: 'application/pdf' });
}

// ---------------------------------------------------------------- the whole pack
/**
 * Everything the office needs for the trip's form(s).
 * @param {object} opts { forms?: form[], onProgress?(text) }
 * @returns {Promise<{ forms: {form, answers, built, answersPdf, answersTxt, folder}[], warnings: string[] }>}
 */
export async function buildSubmission(trip, schedules, splits, { forms = formsFor(trip), only = null, onProgress } = {}) {
  const libs = await loadLibs();
  const all = await db.getFiles(trip.id);
  const meta = all.map(({ blob, thumb, ...m }) => m);
  const blobs = new Map(all.map((f) => [f.id, f]));
  const computed = computeTrip(trip, schedules, splits);
  const out = [];
  const planOf = (form) => attachmentPlan(form, meta, trip).filter((a) => only === null || a.n === only);
  const total = forms.reduce((n, form) => n + planOf(form).reduce((k, a) => k + a.docs.length, 0), 0);
  let done = 0;
  for (const form of forms) {
    const plan = planOf(form);
    const answers = formAnswers(trip, meta, schedules, splits, form);
    const built = [];
    for (const a of plan) {
      built.push(await buildAttachment(libs, a, blobs, { onDoc: (d) => onProgress?.(`Preparing attachment ${a.n}: document ${++done} of ${total}`, d) }));
    }
    const ctx = { trip, form, answers, built, computed, files: meta };
    out.push({
      form, answers, built,
      answersPdf: only === null ? await answersPdf(libs, ctx) : null,
      answersTxt: answersText(trip, form, answers, plan),
      leftOut: leftOut(form, meta).filter((f) => f.category !== INBOX),
      folder: forms.length > 1 ? safe(form.key === 'before' ? '1 Πριν την αναχώρηση' : '2 Μετά την επιστροφή') : '',
    });
  }
  return { forms: out, warnings: out.flatMap((x) => x.built.flatMap((a) => a.warnings)) };
}

export function submissionZipName(trip) {
  return `${safe(`UCY forms ${trip.depart || 'undated'} ${slug(tripLabel(trip))}`).replace(/ /g, '_')}.zip`;
}

/** All of it as one ZIP for the office. */
export async function submissionZip(trip, built) {
  const zip = new window.JSZip();
  for (const x of built.forms) {
    const dir = x.folder ? zip.folder(x.folder) : zip;
    dir.file(safe('00 Στοιχεία φόρμας') + '.pdf', x.answersPdf);
    dir.file(safe('00 Στοιχεία φόρμας') + '.txt', '﻿' + x.answersTxt);
    // double-click to open the form (Windows and macOS open .url shortcuts in the browser)
    dir.file(safe('Μετάβαση στη φόρμα') + '.url', `[InternetShortcut]\r\nURL=${prefillUrl(x.form, x.answers)}\r\n`);
    for (const a of x.built) for (const p of a.parts) dir.file(p.name, p.blob);
  }
  return zip.generateAsync({ type: 'blob', compression: 'STORE' });
}

export { fmtMB, LIMIT, money };
