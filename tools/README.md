# Rate table extraction

Pipeline used to turn the scanned MoF circulars (PDF) into `data/rates-*.json`.

```bash
pdfimages -j circular.pdf pages/p                        # one JPEG per page (300 dpi scans)
python3 ocr_table.py pages/p-0{01..20}.jpg > ocr.json     # removes grid lines, OCRs each cell
python3 ocr_amounts.py pages/p-0{01..20}.jpg > amt.json   # second, digits-only pass on the amount column
python3 build_rates.py ../data/rates-2026-27.json meta-2026-27.json ocr.json
```

`meta-*.json` holds the schedule's title, source and validity, plus `fixAmounts` for cells the OCR misread
(checked by eye against the scan). `build_rates.py` collects the OCR typos seen so far for names and currencies.

Verification used for both circulars: every amount was compared with the second digits-only pass and with the
PDF's own text layer; any amount not confirmed by at least one of them was checked by eye on the scan.

Since 1.7 the bundled 2026–27 table is built from the official CSV instead (`data/official/`), with the same
cleaning the app applies on import:

```bash
node tools/build-from-csv.mjs data/official/subsistence-2026-27.csv tools/meta-2026-27-csv.json data/rates-2026-27.json
```

The OCR'd table and the CSV were compared row by row: 558 of 560 amounts agree. The two that differ were checked on
the scan. Neuquén is ARS 385,700 as the circular prints it; the CSV's 387,500 is corrected in `js/official.js`. Moldova
"elsewhere" is MDL 2,575 as the CSV has it; the OCR had read 2,975. The 2025–26 table (OCR) agrees with the CSV on
every amount that could be paired with a row of that year.
