// Reads a document in the browser (PDF text and a first-page thumbnail, or an image thumbnail)
// and asks classify.js what it probably is. pdf.js is loaded only when the first PDF arrives.
import { classify } from './classify.js';

const THUMB_W = 240;
let pdfjsPromise = null;

function pdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import('../vendor/pdfjs/pdf.min.js').then((lib) => {
      lib.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.js', import.meta.url).href;
      return lib;
    }).catch((e) => { pdfjsPromise = null; throw e; });
  }
  return pdfjsPromise;
}

function canvasToBlob(canvas, quality = 0.8) {
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', quality));
}

/** Text of the first pages (lines kept) and a JPEG thumbnail of page 1. */
export async function readPdf(blob, { maxPages = 3, thumb = true } = {}) {
  const lib = await pdfjs();
  const doc = await lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false, verbosity: 0 }).promise;
  try {
    let text = '';
    for (let p = 1; p <= Math.min(maxPages, doc.numPages); p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      let lastY = null;
      for (const item of content.items) {
        if (!('str' in item)) continue;
        const y = item.transform?.[5];
        if (lastY !== null && Math.abs(y - lastY) > 2) text += '\n';
        else if (text && !text.endsWith('\n') && !text.endsWith(' ')) text += ' ';
        text += item.str;
        if (item.hasEOL) text += '\n';
        lastY = y;
      }
      text += '\n';
    }
    let thumbBlob = null;
    if (thumb) {
      const page = await doc.getPage(1);
      const v1 = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: THUMB_W / v1.width });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;
      thumbBlob = await canvasToBlob(canvas);
    }
    return { text, thumb: thumbBlob, pages: doc.numPages };
  } finally {
    doc.destroy();
  }
}

export async function imageThumb(blob) {
  try {
    const bmp = await createImageBitmap(blob);
    const scale = Math.min(1, THUMB_W / bmp.width);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale);
    canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close?.();
    return await canvasToBlob(canvas);
  } catch { return null; } // e.g. HEIC outside Safari
}

const isPdf = (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name || '');
const isImage = (f) => (f.type || '').startsWith('image/');

/**
 * Thumbnail + suggestion for one stored document.
 * @returns {{thumb: Blob|null, suggestion: object}}
 */
export async function analyze(file, trip) {
  let text = '', thumb = null;
  if (isPdf(file)) {
    try { ({ text, thumb } = await readPdf(file.blob)); } catch { /* damaged or encrypted PDF: fall back to the name */ }
  } else if (isImage(file)) {
    thumb = await imageThumb(file.blob);
  }
  const suggestion = classify({ name: file.name, text, trip: { depart: trip?.depart, return: trip?.return } });
  return { thumb, suggestion };
}

export async function thumbnailOnly(file) {
  if (isPdf(file)) { try { return (await readPdf(file.blob, { maxPages: 0 })).thumb; } catch { return null; } }
  if (isImage(file)) return imageThumb(file.blob);
  return null;
}

/**
 * Every page of a PDF as a JPEG (used when a PDF cannot be copied as-is, e.g. encrypted).
 * @returns {Promise<{blob: Blob, width: number, height: number}[]>} width/height in PDF points
 */
export async function renderPdfPages(blob, scale = 2, quality) {
  const lib = await pdfjs();
  const doc = await lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false, verbosity: 0 }).promise;
  try {
    const out = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const v1 = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;
      out.push({ blob: await canvasToBlob(canvas, quality), width: v1.width, height: v1.height });
    }
    return out;
  } finally { doc.destroy(); }
}
