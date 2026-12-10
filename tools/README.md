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

Easier alternative for future years: the same table is published as CSV on data.gov.cy and can be imported
directly in the app (Settings → Rate schedules).
