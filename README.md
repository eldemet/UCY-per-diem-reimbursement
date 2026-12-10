# Per diem & claims

A small offline web app (PWA) for travel claims:

- **Per diem calculator.** It is built on the Cyprus Ministry of Finance schedule of daily subsistence allowance rates (circular 1769, valid 1 Mar 2025 to 28 Feb 2026). The schedule covers 207 countries and 555 cities or areas, and the rates are built into the app.
- **Reimbursement requests.** For each trip you record the dates and attach the documents (PDF or photo) under these items:
  - parking tickets and bank receipt
  - ticket bookings
  - boarding passes
  - airport-to-destination and destination-to-airport transport, each with its bank receipt
  - the meeting agenda
  - hotel booking, invoice and bank receipt
- **Local storage only.** Trips and documents are kept in your browser (IndexedDB). Nothing is uploaded.
- **Delete protection.** Before anything is deleted, the app warns you and offers to export everything to a ZIP.
- **ZIP import.** You can import a ZIP backup made by the app, or a plain ZIP of earlier claims with one folder per trip. For plain ZIPs, the app guesses the document categories from the file names.

## What it improves over the spreadsheet

| Spreadsheet | App |
|---|---|
| Rate typed in by hand, copied from the PDF | Pick country and city; the rate is looked up from the schedule valid on the departure date |
| One stay per sheet | Several stays per trip (e.g. Brussels then Paris), each with its own rate and currency |
| EUR rate typed in | EUR rate fetched for the departure date (ECB via frankfurter.dev, fallback open.er-api.com), editable |
| Same number of days for every component | Days per component (e.g. lunch provided by the organiser on one day) and a tick box to leave a component out of the claim |
| No total | Per diem total, expenses, grand total, and a printable summary |
| — | Warning when the trip falls outside the schedule's validity, and CSV import for the next circular |

The calculation is unchanged: `daily rate × (1 − reduction) × share × days`, with the spreadsheet's shares (with breakfast: hotel 60%, lunch 20%, dinner 20%; without: hotel 50%, breakfast 10%, lunch 20%, dinner 20%). The shares can be changed in Settings. `npm test` checks the numbers against the spreadsheet.

## Put it on GitHub Pages

1. Create a new repository on GitHub, e.g. `perdiem-pwa` (private is fine if your plan includes Pages for private repos; otherwise public; the repository only contains the app, never your documents).
2. Push this folder:
   ```bash
   git remote add origin https://github.com/<you>/perdiem-pwa.git
   git push -u origin main
   ```
3. In the repository, open **Settings → Pages** and set **Source: GitHub Actions**.
4. The workflow in `.github/workflows/pages.yml` runs the tests and publishes the site. The address appears in the Actions run and under Settings → Pages, typically `https://<you>.github.io/perdiem-pwa/`.
5. Open that address on your phone or laptop and use **Install** (Chrome/Edge) or **Share → Add to Home Screen** (Safari) to install it as an app. After the first visit it works offline.

To try it locally: `python3 -m http.server 8000` in this folder, then open http://localhost:8000.

## Your data

- Data lives in the browser profile on each device, separately. A trip added on your phone is not on your laptop; move it with **Export trip as ZIP** → **Import ZIP**.
- Clearing site data, or uninstalling the app, deletes it. The app asks the browser for persistent storage and reminds you to export if you have not done so for 30 days.
- Backups (`perdiem-claims-backup_YYYY-MM-DD.zip`) contain `manifest.json` (for restoring), one folder per trip with documents grouped by category, a printable `summary.html` per trip, and `index.csv` listing all trips.

## Updating the rates

The bundled schedule expired on 28 Feb 2026. When the new circular is published:

1. In **Settings → Rate schedules**, download the current schedule as CSV.
2. Update the amounts (columns `Country, Location, Currency, ISO, Amount`).
3. Import it with its validity dates. Trips departing in that period use it automatically.

To bundle a schedule into the app instead, add the JSON to `data/`, list it in `js/rates.js` (`BUNDLED`) and `sw.js` (`SHELL`), and bump `VERSION` in `sw.js`. `tools/` contains the OCR scripts used to extract the 2025–26 table from the scanned PDF (Tesseract + OpenCV); they will need small adjustments for a new layout.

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
js/categories.js             document categories and file-name guessing
sw.js, manifest.webmanifest  offline support and install
```

Third-party: JSZip (MIT or GPLv3, `vendor/`), Barlow fonts (SIL Open Font License, `fonts/`).
