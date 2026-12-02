# Penny Wise

A small offline-first PWA for logging personal expenses. Plain HTML, CSS and JS, no build step, no backend.
Data stays on the phone (localStorage). Copy rows out and paste them into the monthly Google Sheet.

## Run locally

```bash
python3 -m http.server 5173
```

Open http://localhost:5173. Service workers need `localhost` or HTTPS.

## Put it on your iPhone

The app has to be served over HTTPS (for example GitHub Pages or Netlify). Open the URL in Safari, tap Share,
then Add to Home Screen. It works offline after the first visit.

## Files

- `index.html`, `style.css`, `app.js`: the app
- `sw.js`: caches the app files for offline use. Bump `VERSION` whenever you change an app file
- `manifest.webmanifest`, `icons/`: install details and icons

## How it works

- Types are a fixed list (see `TYPES` in `app.js`). Categories are free text; the app remembers each category's last type and amount.
- Currencies: INR (default), USD, EUR, AED, THB. Each expense stores the rate it was saved with. Rates come from
  api.frankfurter.dev; AED is worked out from its fixed USD peg.
- Copy format (tab separated): DATE, AMOUNT (in rupees), EXPENSE CATEGORY, TYPE OF EXPENSE, INFO.
  For other currencies the original amount goes in INFO.
- Back up from Settings. Safari can clear a site's storage, so a backup file is the safety net.
