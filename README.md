# Trip Ledger

A small local Flask app for recording business-trip tickets and exporting a monthly PDF summary. It uses JSON files on disk and does not use a database.

## Run

From this folder, install dependencies and start the app:

```powershell
& .\.venv\Scripts\python.exe -m pip install -r requirements.txt
& .\.venv\Scripts\python.exe app.py
```

Open `http://127.0.0.1:5000`. The server binds to localhost only. Stop it with `Ctrl+C`.

## Use

Enter the user's name and e-mail, choose a travel date and ticket, then save. In Monthly report, choose a user and one of that user's months to download a PDF. Each export is also retained in `exporty/`.

## Local files

- `uzivatele/`: one UTF-8 JSON file per user and month. User identity is keyed by a normalized name and a hash of the e-mail address; each trip stores the ticket name and price as used at the time of entry.
- `exporty/`: generated PDFs named with the user's name, month, and total price.
- `tickets.json`: editable ticket catalog. Each item has a unique `id`, display `name`, and decimal `price` string.
- `translations.json`: editable `en` and `cs` interface and PDF labels. Add the same keys to each language when extending the UI.

These are ordinary local files, so back up `uzivatele/` and `exporty/` as needed. This app is intended for use on the same trusted computer; it does not provide sign-in or multi-user access control.

## Tests

```powershell
& .\.venv\Scripts\python.exe -m pytest -q
```
