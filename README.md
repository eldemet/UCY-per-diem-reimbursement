# Per diem & claims

A small offline web app (PWA) for travel claims:

- **Per diem calculator.** It is built on the Cyprus Ministry of Finance schedules of daily subsistence allowance rates abroad, which are built into the app:
  - circular 1786, valid 1 Mar 2026 to 28 Feb 2027 (207 countries, 560 cities or areas)
  - circular 1769, valid 1 Mar 2025 to 28 Feb 2026 (207 countries, 555 cities or areas)

  Each trip uses the schedule valid on its departure date.
- **Upload first, sort after.** Start a trip by choosing all its documents at once (PDFs or photos). The app reads the text of each PDF and suggests what it is (boarding pass, ticket booking, hotel invoice, bank receipt, taxi receipt, agenda…), together with its date, a description and, for bank receipts, the amount paid. You check each suggestion, correct it if needed and file it, or file all at once. Boarding passes also suggest the trip dates and route, and the amount paid for each item is the total of its bank receipts (the only documents that carry an amount). Photos and scans have no readable text, so for those you choose the type yourself. Nothing leaves the device: the reading is done in the browser with pdf.js.
- **Reimbursement requests.** Each trip has its dates and a checklist of the documents (PDF or photo) under these items:
  - parking tickets and bank receipt
  - ticket bookings
  - boarding passes
  - airport-to-destination and destination-to-airport transport, each with its bank receipt
  - the meeting agenda
  - hotel booking, invoice and bank receipt
- **Local storage only.** Trips and documents are kept in your browser (IndexedDB). Nothing is uploaded.
- **Delete protection.** Before anything is deleted, the app warns you and offers to export everything to a ZIP.
- **Claim package.** One PDF to submit or print: the claim summary (with the UCY and KIOS logos), then every document in checklist order. Original PDFs are copied as they are, photos get their own page with a caption, every page is numbered, and the summary gives the page of each document.
- **ZIP import.** You can import a ZIP backup made by the app, or a plain ZIP of earlier claims with one folder per trip. For plain ZIPs, the app guesses the document categories from the file names.

## What it improves over the spreadsheet

| Spreadsheet | App |
|---|---|
| Rate typed in by hand, copied from the PDF | Pick country and city; the rate is looked up from the schedule valid on the departure date |
| One stay per sheet | Several stays per trip (e.g. Brussels then Paris), each with its own rate and currency |
| EUR rate typed in | EUR rate fetched for the departure date (ECB via frankfurter.dev, fallback open.er-api.com), editable |
| Same number of days for every component | Days per component (e.g. lunch provided by the organiser on one day) and a tick box to leave a component out of the claim |
| No total; hotel share read off as a number | Hotel paid at actual cost up to the hotel allowance, meals as per diem, other expenses at cost, one total |
| — | A printable summary, and a claim package: one PDF with the summary followed by every document, page-numbered |
| — | Warning when the trip falls outside the schedule's validity, and CSV import for the next circular |

How the claim is worked out:

- Each share of the per diem is `daily rate × (1 − reduction) × share × days`, with the spreadsheet's shares (with breakfast: hotel 60%, lunch 20%, dinner 20%; without: hotel 50%, breakfast 10%, lunch 20%, dinner 20%). The shares can be changed in Settings.
- **Meals** (lunch, dinner, and breakfast when the booking has none) are paid as per diem.
- **Hotel**: the hotel share is a ceiling. The hotel is reimbursed at its actual cost (the Hotel item's amount paid, normally from its bank receipts), or at the hotel allowance if the hotel cost more.
- **Other expenses** (parking, tickets, transfers, other) are reimbursed at cost.
- Total claim = meals + hotel + other expenses. `npm test` checks the numbers against the spreadsheet, and the document suggestions against sample texts.

## Put it on GitHub Pages

1. Create a new repository on GitHub, e.g. `perdiem-pwa` (private is fine if your plan includes Pages for private repos; otherwise public; the repository only contains the app, never your documents).
2. Push this folder:
   ```bash
   git remote add origin https://github.com/<you>/perdiem-pwa.git
   git push -u origin main
   ```
3. In the repository, open **Settings → Pages** and set **Source: GitHub Actions**.
4. Every push to `main` runs `.github/workflows/pages.yml`, which runs the tests and publishes the site. The address appears in the Actions run and under Settings → Pages, typically `https://<you>.github.io/perdiem-pwa/`.
5. Open that address and press **Install app** on the Trips screen. On a computer it shows a QR code to open the app on your phone; on Android, Chrome and Edge it opens the browser's install dialog; on iPhone and iPad it shows the **Share → Add to Home Screen** steps. After the first visit it works offline.

To try it locally: `python3 -m http.server 8000` in this folder, then open http://localhost:8000.

## Your data

- Data lives in the browser profile on each device, separately. A trip added on your phone is not on your laptop; move it with **Export trip as ZIP** → **Import ZIP**.
- Clearing site data, or uninstalling the app, deletes it. The app asks the browser for persistent storage and reminds you to export if you have not done so for 30 days.
- Backups (`perdiem-claims-backup_YYYY-MM-DD.zip`) contain `manifest.json` (for restoring), one folder per trip with documents grouped by category (unsorted ones in `0-To-sort`), a printable `summary.html` per trip, `index.csv` listing all trips and `documents.csv` listing every document with its type, date, amount and description.
- A ZIP of earlier claims that was not made by the app (one folder per trip) is imported with all its documents in each trip's “To sort” list, with suggestions.

## Updating the rates

The Public Administration and Personnel Department publishes a new circular every February, valid from 1 March. When the 2027–28 one comes out:

1. Download its CSV from the government open-data portal: data.gov.cy, dataset “Πίνακας Επιδόματος Συντήρησης Εξωτερικού”.
2. In **Settings → Rate schedules → Import a new schedule**, choose the file. The app reads the official columns (`COUNTRY, TOWN, DATE_FROM, DATE_TO, AMOUNT, CURRENCY, CURRENCY CODE`) and the validity dates directly.
3. Trips departing in that period use it automatically. An imported schedule takes precedence over a bundled one for the same period.

You can also download any schedule from Settings as CSV (`Country, Location, Currency, ISO, Amount`), edit it and import it with validity dates.

To bundle a schedule into the app instead, add the JSON to `data/`, list it in `js/rates.js` (`BUNDLED`) and `sw.js` (`SHELL`), and bump `VERSION` in `sw.js`. `tools/` has the OCR pipeline used for the scanned circulars (see `tools/README.md`).

## Files

```
index.html, css/app.css      shell and styles
js/app.js                    screens and interaction
js/perdiem.js                calculation (pure functions, tested)
js/trip.js, js/summary.js    trip model, totals, printable summary
js/rates.js, data/           rate schedules, CSV import/export
js/fx.js                     exchange rates
js/db.js                     IndexedDB storage
js/zip.js                    ZIP export/import (JSZip, vendored)
js/install.js                install on phone/computer, QR code (qrcode-generator, vendored)
js/package.js                claim package PDF (pdf-lib + fontkit, vendored, loaded on demand)
js/categories.js             document categories (items and slots)
js/classify.js               suggestions from file name and text: type, date, amount, route (pure, tested)
js/suggest.js                PDF text and thumbnails with pdf.js (vendored, loaded on demand)
sw.js, manifest.webmanifest  offline support and install
```

Third-party: JSZip (MIT or GPLv3, `vendor/`), pdf.js 4.10 (Apache 2.0, `vendor/pdfjs/`), pdf-lib 1.17 and @pdf-lib/fontkit (MIT, `vendor/pdf-lib/`), qrcode-generator (MIT, `vendor/qrcode/`), Barlow and Source Sans 3 fonts (SIL Open Font License, `fonts/`). The UCY and KIOS logos belong to their institutions.
