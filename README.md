# Per diem & claims

A small offline web app (PWA) for University of Cyprus travel claims:

- **Per diem calculator.** It is built on the Cyprus Ministry of Finance schedules of daily subsistence allowance rates abroad, which are built into the app:
  - circular 1786, valid 1 Mar 2026 to 28 Feb 2027 (207 countries, 560 cities or areas), taken from the official [data.gov.cy CSV](https://www.data.gov.cy/el/dataset/pinakas-epidomatos-syntirisis-exoterikoy) and checked against the circular
  - circular 1769, valid 1 Mar 2025 to 28 Feb 2026 (207 countries, 555 cities or areas)

  Each trip uses the schedule valid on its departure date.
- **UCY policy 228/2026.** New trips follow the University's policy on official travel abroad: the overnight allowance is 60% of the daily rate as a lump sum, without receipts, and lunch and dinner are 20% each, less any meals provided. A private car to the airport adds €30, and airport parking is paid up to €50. The earlier rule (hotel at actual cost, up to the hotel share) stays available per trip, for exceptions approved before the trip and for programmes whose contract requires it.
- **Submit to UCY.** For the University's electronic forms, the app prepares:
  - the answer to every question, in the form's own wording, each with a copy button;
  - one PDF per attachment (Επισυναπτόμενο 1–8), split into parts when needed to stay under the form's 10 MB per file.

  “Download everything for the office” saves all of it as one ZIP for the administrator. With an advance payment it prepares both forms, before departure and after return. Each form ends with a **Go to the form** link.
- **Upload first, sort after.** Start a trip by choosing all its documents at once (PDFs or photos). The app reads the text of each PDF and suggests what it is (boarding pass, air-ticket invoice or e-ticket, registration, certificate of attendance, taxi in Cyprus or abroad, bank receipt, programme…), together with its date, a description and, for bank receipts, the amount paid. You check each suggestion, correct it if needed and file it, or file all at once. Boarding passes also suggest the trip dates and route, and the amount paid for each item is the total of its bank receipts (the only documents that carry an amount). Photos and scans have no readable text, so for those you choose the type yourself. Nothing leaves the device: the reading is done in the browser with pdf.js.
- **Reimbursement requests.** Each trip has its dates and a checklist of the documents (PDF or photo). The items follow the form's attachments:

  | Item | Attachment (single form) |
  |---|---|
  | Air ticket: invoice or agency receipt, e-ticket, bank receipt | 1, 2 |
  | Boarding passes | 3 |
  | Airport parking in Cyprus; taxi or bus in Cyprus | 4 |
  | Airport to destination; destination to airport; travel to another city | 5 |
  | Programme, acceptance email or invitation | 6 |
  | Certificate of attendance | 7 |
  | Registration fee; paper, poster or slides; other documents | 8 |
  | Hotel (only for an approved exception, or under the actual-cost rule) | 8 |

  Optional items (certificate, registration, taxi in Cyprus…) never count as missing.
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

How the claim is worked out. Each share of the per diem is `daily rate × (1 − reduction) × share × days`.

Under **UCY policy 228/2026** (the default for new trips; change it in Settings):

- **Overnight allowance:** 60% of the daily rate for each night, without receipts. It can be left out, for instance when another body pays the hotel.
- **Meals:** lunch 20% and dinner 20%, each for every night, less the meals provided by the organisers. The policy pays half the meal allowance on the departure and return days, which comes to the same total.
- **Airport in Cyprus:** €30 for a private car (€15 each way, no receipt). Parking receipts are paid up to €50 on top. Taxis and buses are paid at cost.
- **Air ticket and other costs** are paid at cost. The ticket is left out when the University pays the travel agency directly.
- 20% reduction after 30 days in the same city: enter it as the stay's reduction.

Under **actual hotel cost, up to the allowance** (the spreadsheet's logic):

- The shares follow the spreadsheet: with breakfast, hotel 60%, lunch 20%, dinner 20%; without breakfast, hotel 50%, breakfast 10%, lunch 20%, dinner 20%. They can be changed in Settings.
- Meals are paid as per diem.
- The hotel is reimbursed at its actual cost, up to the hotel share.

Both rules: total claim = per diem + other expenses.

`npm test` checks:
- the numbers against the spreadsheet and the policy;
- the bundled rates against the official CSV;
- the form answers and attachment mapping;
- the document suggestions against sample texts.

The guide's rule that costs are claimable from the day before the event to the day after is checked when you enter the event dates.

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

## Submitting to the University

Policy 228/2026 replaces the paper forms with electronic ones (Microsoft Forms, UCY sign-in):

- **“Ενιαία Υποβολή Στοιχείων Ταξιδιού”**: the single submission after the trip, within 7 working days of returning. The advance-payment link (forms.cloud.microsoft/e/iWgqw53wSD) opens this same form, used before departure.
- **“Υποβολή Εξόδων Ταξιδιού – Μετά την Επιστροφή”**: after return, to settle an advance.

Tick “Advance payment” under Trip details to prepare the advance (before departure) and the settlement (after return) instead of the single submission. For KIOS, both forms also ask for the research project (“Αριθμός / Ακρωνύμιο Ερευνητικού Έργου”). The app offers the KIOS project list from the form and picks the one matching the trip's project name. For a project missing from that list, choose “Other project” and type its name: the form's list has no “Other”, so the app notes this and adds the name to the comments for the office. The Άρθρο (budget article) of KIOS trips defaults to “KIOS funding”; change it per trip, or the default in Settings.

The pack for the office contains:

- `00 Στοιχεία φόρμας.pdf` and `.txt`: every answer, in the form's wording, with the attachments list, anything missing and an indicative calculation.
- `Επισυναπτόμενο N - ….pdf`: the documents for that attachment, in checklist order. Original PDFs are copied unchanged and photos get a captioned page. A file over 9.5 MB is split into parts. A single scan that is too big is reduced in size.
- `Μετάβαση στη φόρμα.url`: opens the form. The answers sheet also ends with a link to it.

### Filling in the form automatically

The “Go to the form” links are Microsoft Forms pre-filled links: they carry every answer except the file uploads, by question id (`&r<question id>=value`). The ids were read from the live forms (v6.7, December 2026) and are kept in `js/ucyform.js`.

Microsoft Forms applies these values only after the form's owner, UCY's Τομέας Διαχείρισης Επιχειρησιακών Πόρων, switches on **⋯ → Get pre-filled URL → Enable pre-filled answers**. Until then the form opens empty: this was tested in December 2026. Once it is on, the same links fill the form with no change to the app, and the person can still edit every answer before submitting. Files can never be pre-filled, so the attachment PDFs are always uploaded by hand. If the University edits a form, its question ids may change; they are listed in `js/ucyform.js`.

Your entity (Τμήμα / Οντότητα) and department code are saved in Settings and filled in for new trips. Before departure, the pack holds the attachments that exist by then (1, 2, 6 and 8).

## Updating the rates

The Public Administration and Personnel Department publishes a new circular every February, valid from 1 March. The browser cannot download the official CSV directly, because data.gov.cy does not allow it from other sites. When the 2027–28 rates come out:

1. Download the CSV from data.gov.cy, dataset [“Πίνακας Επιδόματος Συντήρησης Εξωτερικού”](https://www.data.gov.cy/el/dataset/pinakas-epidomatos-syntirisis-exoterikoy). The yearly file or the all-years file both work.
2. In **Settings → Rate schedules → Import a new schedule**, choose the file. The app reads the official columns (`COUNTRY, TOWN, DATE_FROM, DATE_TO, AMOUNT, CURRENCY, CURRENCY CODE`) and the validity dates. It then cleans the data (`js/official.js`):
   - maps the CSV's spellings to the names your trips use (ANDORA → Andorra, Almati → Almaty, Odessa → Odesa, “All Towns” → All areas…);
   - corrects its known currency-code errors (Tanzania KES → TZS, Sierra Leone SLL → SLE, New Caledonia CFPF → XPF, Bulgaria BGN → EUR from 2026);
   - turns seasonal rows into seasonal rates.

   Settings lists every correction it made.
3. Trips departing in that period use it automatically. An imported schedule takes precedence over a bundled one for the same period.

Where the 2026–27 CSV and the circular disagree, the app follows the circular:

- Argentina, Neuquén: the circular has ARS 385,700, the CSV 387,500.
- Moldova, elsewhere: the CSV's MDL 2,575 matches the circular. The earlier OCR'd table had this wrong, and it is now corrected.

You can also download any schedule from Settings as CSV (`Country, Location, Currency, ISO, Amount`), edit it and import it with validity dates.

To bundle a schedule into the app instead:

1. Put the official CSV in `data/official/` and run `node tools/build-from-csv.mjs data/official/<file>.csv tools/<meta>.json data/<rates>.json`. It uses the same cleaning as the app, and records the CSV's checksum and the corrections in the JSON.
2. List the JSON in `js/rates.js` (`BUNDLED`) and `sw.js` (`SHELL`).
3. Bump `VERSION` in `sw.js`.

`tools/` also has the OCR pipeline used for the scanned circulars (see `tools/README.md`).

## Files

```
index.html, css/app.css      shell and styles
js/app.js                    screens and interaction
js/perdiem.js                calculation (pure functions, tested)
js/trip.js, js/summary.js    trip model, totals, printable summary
js/rates.js, data/           rate schedules, CSV import/export
js/official.js               cleaning of the data.gov.cy CSV: names, currency codes, errata, seasons (pure, tested)
js/ucyform.js                the UCY electronic forms: questions, attachments, answers from a trip (pure, tested)
js/submission.js             pack for the forms: one PDF per attachment under 10 MB, answers sheet, ZIP
js/fx.js                     exchange rates
js/db.js                     IndexedDB storage
js/zip.js                    ZIP export/import (JSZip, vendored)
js/install.js                install on phone/computer, QR code (qrcode-generator, vendored)
js/package.js                claim package PDF (pdf-lib + fontkit, vendored, loaded on demand)
js/categories.js             document categories (items and slots) and their form attachments
js/classify.js               suggestions from file name and text: type, date, amount, route (pure, tested)
js/suggest.js                PDF text and thumbnails with pdf.js (vendored, loaded on demand)
sw.js, manifest.webmanifest  offline support and install
```

Third-party: JSZip (MIT or GPLv3, `vendor/`), pdf.js 4.10 (Apache 2.0, `vendor/pdfjs/`), pdf-lib 1.17 and @pdf-lib/fontkit (MIT, `vendor/pdf-lib/`), qrcode-generator (MIT, `vendor/qrcode/`), Barlow and Source Sans 3 fonts (SIL Open Font License, `fonts/`). The UCY and KIOS logos belong to their institutions.
