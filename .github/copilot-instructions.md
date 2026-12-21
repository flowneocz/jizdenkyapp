# Project Notes

- Netlify app: static front end in `public/`, one serverless function `netlify/functions/api.mjs` (routes under `/api/*`).
- Trips are stored in Netlify Blobs (store `business-trips`, one blob per trip). Netlify has no writable disk: never write files at runtime.
- The user list is `uzivatele/uzivatele.json` (`name`, `email`, `department`) and is bundled at deploy time; name, e-mail and department are always taken from it server-side.
- Ticket options live in `tickets.json`; "Other" (free description + price) is built in. All UI/PDF text lives in `translations.json` (`en` and `cs`).
- PDFs are generated on request with pdf-lib and the embedded DejaVu fonts (`netlify/functions/lib/fonts.mjs`, regenerate with `node scripts/build-fonts.mjs`) and are returned as downloads.
- Run tests with `npm test`; run locally with `npx netlify dev --offline`.
