# Clay Scorekeeper

Mobile-first installable PWA for scoring sporting clays and 5-stand rounds, tracking multiple shooters, and reviewing high-school progress over time.

## Run

```bash
npm install
npm start
```

The app listens on `http://0.0.0.0:3000`. Data is stored in `data/clay.db`. Uploaded scorecard photos go in `data/uploads/`.

Tesseract OCR is used locally (`tesseract` on the server, with `tesseract.js` as a fallback). No paid OCR API key is required.

## Features

- Bottom-tab phone UI with large tap targets and daylight-readable contrast
- Shooter profiles, multi-shooter rounds, and on-the-fly shooter creation
- Sporting clays, 5-stand, and custom station setups
- Scan or upload a paper match sheet, then tap-to-fix station bird counts
- Batch hit entry after each station, with autosave
- Course name, city, date, and remembered course chips
- History filters, trend charts, per-station percentages, CSV export
- Backfill past rounds by scanning a completed card or entering scores by hand

## Wipe local data

```bash
npm run wipe
```

The live app is meant to start with empty history and no sample scores.
