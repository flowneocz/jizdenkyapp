# Project Notes

- This is a local-only Flask app; do not introduce a database or remote service.
- Persist monthly trip records as UTF-8 JSON files in `uzivatele/` and PDF exports in `exporty/`.
- Keep ticket definitions in `tickets.json` and all user-facing text in `translations.json` (`en` and `cs`).
- Preserve the ticket name and price snapshot in each trip record so catalog edits do not change historical reports.
- Run the focused suite with `.venv/Scripts/python.exe -m pytest -q` after behavior changes.