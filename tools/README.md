# Rate table extraction

Scripts used to turn the scanned MoF circular (PDF) into `data/rates-2025-26.json`.

```bash
pdfimages -j circular.pdf pages/p          # one JPEG per page (300 dpi scans)
python3 ocr_table.py pages/p-0{01..21}.jpg > ocr.json   # removes grid lines, OCRs each cell
python3 build_rates.py                      # parses rows into countries/locations (reads /tmp/ocr*.json)
```

`build_rates.py` contains fixes specific to the 2025–26 scan (OCR typos, ISO currency codes).
For 2025–26 every amount was cross-checked against a second digits-only OCR pass and the PDF's
own text layer; the few disagreements were checked by eye.
