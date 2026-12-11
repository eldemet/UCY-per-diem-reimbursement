// Small pictograms in the spirit of airport wayfinding signs. 24×24, stroke-based.
const P = {
  parking: '<rect x="3.5" y="3.5" width="17" height="17" rx="3"/><path d="M9.5 17V7h3.5a3 3 0 0 1 0 6H9.5"/>',
  ticket: '<path d="M3 8a2 2 0 0 0 0 4v0a2 2 0 0 0 0 4v1.5h18V16a2 2 0 0 1 0-4 2 2 0 0 1 0-4V6.5H3z"/><path d="M15 6.5v11" stroke-dasharray="1.6 1.8"/>',
  boarding: '<rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="M16.5 5v14" stroke-dasharray="1.6 1.8"/><path transform="matrix(-1 0 0 1 20.6 0)" d="m6 13.5 2.6-.4 2.6-3.1 1 .3-1.4 2.6 2.3-.3.8-.9.7.2-.6 1.6.6 1.4-.7.2-.8-.8-2.4.2.9 2.8-1 .3-2.2-3.3-2.6-.3z" fill="currentColor" stroke="none"/>',
  transfer: '<path d="M4 16V12l2-4.5h9l2.5 4.5H19a1 1 0 0 1 1 1v3"/><circle cx="7.5" cy="16.5" r="1.8"/><circle cx="16" cy="16.5" r="1.8"/><path d="M4 12h16"/><path d="M14 3.5h6m-2-2 2 2-2 2"/>',
  transferBack: '<path d="M4 16V12l2-4.5h9l2.5 4.5H19a1 1 0 0 1 1 1v3"/><circle cx="7.5" cy="16.5" r="1.8"/><circle cx="16" cy="16.5" r="1.8"/><path d="M4 12h16"/><path d="M10 3.5H4m2-2-2 2 2 2"/>',
  agenda: '<path d="M6 3.5h8.5L19 8v12.5H6z"/><path d="M14.5 3.5V8H19M9 12h7M9 15h7M9 18h4"/>',
  hotel: '<path d="M3 6v13M3 15h18v4M21 15v-3a3 3 0 0 0-3-3h-7v6"/><circle cx="7" cy="11.5" r="2"/>',
  other: '<path d="m20 11.5-8.2 8.2a5 5 0 0 1-7.1-7.1l8.6-8.6a3.4 3.4 0 0 1 4.8 4.8l-8.6 8.6a1.7 1.7 0 0 1-2.4-2.4l7.9-7.9"/>',
  plane: '<path transform="matrix(-1 0 0 1 24 0)" d="M3 13.5 8.5 13l4.8-6.2h2.1l-2.6 6 4.9-.4 1.7-2h1.4l-1.2 3.1 1.2 3h-1.4l-1.7-1.9-4.9-.3 2.6 6h-2.1L8.5 14.1 3 13.6z" fill="currentColor" stroke="none"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  upload: '<path d="M12 16V4m-4.5 4.5L12 4l4.5 4.5M4.5 15v4.5h15V15"/>',
  trash: '<path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10 11v5.5M14 11v5.5"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
  download: '<path d="M12 4v12m-4.5-4.5L12 16l4.5-4.5M4.5 20h15"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  warn: '<path d="M12 3.5 2.5 20h19z"/><path d="M12 10v4.5M12 17v.5"/>',
  print: '<path d="M7 9V3.5h10V9M7 17H4.5V9.5h15V17H17"/><path d="M7 14h10v6.5H7z"/>',
  zip: '<path d="M6 3.5h8.5L19 8v12.5H6z"/><path d="M11 3.5v2h1.5v2H11v2h1.5v2H11v2.5h1.5"/>',
  calc: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8.5 11.5h1M12 11.5h1M15.5 11.5h0M8.5 15h1M12 15h1M8.5 18h1M12 18h1M15.5 15v3"/>',
  list: '<path d="M8 6.5h12M8 12h12M8 17.5h12M4 6.5h.5M4 12h.5M4 17.5h.5"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
  file: '<path d="M6 3.5h8.5L19 8v12.5H6z"/><path d="M14.5 3.5V8H19"/>',
  move: '<path d="M4 12h15m-4-4 4 4-4 4"/>',
  phone: '<rect x="6.5" y="2.5" width="11" height="19" rx="2.2"/><path d="M10.5 18.5h3"/>',
  share: '<path d="M12 3.5v11M8 7l4-3.5L16 7"/><path d="M8.5 10.5H6v10h12v-10h-2.5"/>',
  dots: '<circle cx="12" cy="5.5" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="18.5" r="1.3" fill="currentColor"/>',
};

export function icon(name, cls = '') {
  return `<svg class="ico ${cls}" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${P[name] || ''}</svg>`;
}
