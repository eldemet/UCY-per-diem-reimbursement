// Installing the app on a phone or computer.
// Chrome, Edge and Android browsers offer a native install prompt (beforeinstallprompt);
// iPhone and iPad need "Share → Add to Home Screen"; on a computer a QR code opens the app on a phone.

let deferred = null;
const listeners = new Set();
const notify = () => listeners.forEach((fn) => fn());

export function initInstall() {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; notify(); });
  window.addEventListener('appinstalled', () => { deferred = null; localStorage.setItem('perdiem-installed', '1'); notify(); });
}
export const onInstallChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

export function isStandalone() {
  return window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

export function device() {
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const android = /Android/.test(ua);
  const browser = /SamsungBrowser/.test(ua) ? 'samsung' : /Firefox|FxiOS/.test(ua) ? 'firefox' : /Edg/.test(ua) ? 'edge'
    : /CriOS|Chrome|Chromium/.test(ua) ? 'chrome' : /Safari/.test(ua) ? 'safari' : 'other';
  return { ios, android, mobile: ios || android || /Mobi/.test(ua), browser, canPrompt: !!deferred };
}

/** Whether to show an "Install app" button at all. */
export function installOffered() { return !isStandalone(); }

export async function promptInstall() {
  if (!deferred) return 'unavailable';
  deferred.prompt();
  const choice = await deferred.userChoice.catch(() => ({ outcome: 'dismissed' }));
  deferred = null; notify();
  return choice?.outcome || 'dismissed';
}

export const appUrl = () => location.origin + location.pathname.replace(/index\.html$/, '');

let qrLoaded = null;
function loadQr() {
  if (window.qrcode) return Promise.resolve(window.qrcode);
  if (!qrLoaded) {
    qrLoaded = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'vendor/qrcode/qrcode.js';
      s.onload = () => resolve(window.qrcode);
      s.onerror = () => { qrLoaded = null; reject(new Error('QR code unavailable')); };
      document.head.appendChild(s);
    });
  }
  return qrLoaded;
}

/** SVG QR code for a URL (black on white, quiet zone included). */
export async function qrSvg(text) {
  const qrcode = await loadQr();
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount(), q = 4, size = n + q * 2;
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + q} ${r + q}h1v1h-1z`;
  return `<svg class="qr" viewBox="0 0 ${size} ${size}" role="img" aria-label="QR code for ${text.replace(/"/g, '')}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#1A1D21"/></svg>`;
}
