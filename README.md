# Trip Ledger

Records business-trip ticket costs per employee and exports PDF summaries. Runs on Netlify: static page + one serverless function, data in Netlify Blobs.

## Use

1. **Record a trip** – pick your name (e-mail and department are filled in automatically), the travel date and the price: *Single journey* (72 CZK), *Multiple journeys* (100 CZK) or *Other* (enter a description and a price).
2. **Monthly report** – PDF with all trips of one employee in a month (name, e-mail, department).
3. **Department summary** (third tab) – choose a department and a month; the PDF lists each employee's trips count and total, the department total and the export date.

Each saved trip contains: name, e-mail, department, day, month, full date, ticket name/description, price.

## Configuration files

- `uzivatele/uzivatele.json` – list of employees `{ "name", "email", "department" }`. Edit and redeploy to change it.
- `tickets.json` – fixed price options (`id`, `name`, `price`).
- `translations.json` – English and Czech texts for the page and PDFs.

## Develop

```
npm install
npm test
npx netlify dev --offline   # http://localhost:8888, uses a local Blobs sandbox
```

## Deploy to Netlify

1. Push the repository to GitHub/GitLab and use *Add new site → Import an existing project* (build command: none, publish dir and functions are read from `netlify.toml`), or run `npx netlify deploy --prod`.
2. No environment variables are needed; Netlify Blobs is configured automatically for functions.
3. Note: there is no sign-in – anyone with the URL can record trips and download reports. Restrict access (e.g. password protection / site visitor access on a paid plan, or add authentication) if the data is sensitive.

## Deleting trips

The page `/delete` (not linked from the main page) removes the saved trips of one user in one month, or all trips in a month. It is protected by a password stored in the Netlify environment variable `DELETE_PASSWORD` (Site configuration → Environment variables; mark it as a secret). If the variable is not set, deleting is disabled. Locally, put `DELETE_PASSWORD=...` into a `.env` file (see `.env.example`).
