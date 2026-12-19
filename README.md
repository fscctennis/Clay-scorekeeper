# Clay Scorekeeper

Offline-first installable PWA for scoring sporting clays and 5-stand rounds. All shooters, courses, rounds, and station scores stay in IndexedDB on the phone. No backend server is required.

Live app: [https://fscctennis.github.io/Clay-scorekeeper/](https://fscctennis.github.io/Clay-scorekeeper/)

## Develop

```bash
npm install
npm run dev
```

## Production build

```bash
npm run build
npm run preview
```

The production preview is served at `http://127.0.0.1:4173/Clay-scorekeeper/`.

## GitHub Pages

Pushes to `main` build `dist/` and deploy with GitHub Actions. The Vite base path is `/Clay-scorekeeper/`.

## Privacy

The published site contains no personal scores. Family history lives only on the phone unless you export a JSON backup or CSV file.

## Features

- Sporting clays, 5-stand, and custom station setups
- On-device Tesseract.js OCR for match sheets and old scorecards, with tap-to-fix
- Batch hit entry after each station, with immediate IndexedDB autosave
- History filters, trend charts, per-station percentages
- CSV export plus JSON backup export and restore
