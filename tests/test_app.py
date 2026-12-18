import json
from pathlib import Path

import app as trip_app


def test_trip_is_saved_and_monthly_pdf_is_exported(tmp_path, monkeypatch):
    user_dir = tmp_path / "uzivatele"
    export_dir = tmp_path / "exporty"
    monkeypatch.setattr(trip_app, "USER_DIR", user_dir)
    monkeypatch.setattr(trip_app, "EXPORT_DIR", export_dir)
    trip_app.app.config.update(TESTING=True)
    client = trip_app.app.test_client()

    response = client.post("/api/trips", json={
        "name": "Jana Nováková", "email": "jana@example.cz",
        "date": "2026-11-04", "ticket_id": "single",
    })

    assert response.status_code == 200
    record_path = next(user_dir.glob("*.json"))
    record = json.loads(record_path.read_text(encoding="utf-8"))
    assert record["trips"][0]["price"] == "35.00"
    assert record["trips"][0]["ticket"] == "Single ticket"

    report_response = client.post("/api/reports", json={
        "user_id": record_path.name.rsplit("_", 1)[0],
        "month": "2026-11", "language": "cs",
    })

    assert report_response.status_code == 200
    assert report_response.mimetype == "application/pdf"
    exported_pdf = next(export_dir.glob("*.pdf"))
    assert exported_pdf.read_bytes().startswith(b"%PDF")
    assert "35-00" in exported_pdf.name


def test_trip_rejects_invalid_ticket(tmp_path, monkeypatch):
    monkeypatch.setattr(trip_app, "USER_DIR", tmp_path / "uzivatele")
    trip_app.app.config.update(TESTING=True)

    response = trip_app.app.test_client().post("/api/trips", json={
        "name": "Jana", "email": "jana@example.cz",
        "date": "2026-11-04", "ticket_id": "unknown",
    })

    assert response.status_code == 400
    assert response.json["error"] == "invalid_ticket"
    assert not (tmp_path / "uzivatele").exists()


def test_homepage_and_bootstrap_load():
    trip_app.app.config.update(TESTING=True)
    client = trip_app.app.test_client()

    page_response = client.get("/")
    bootstrap_response = client.get("/api/bootstrap")

    assert page_response.status_code == 200
    assert b"trip-form" in page_response.data
    assert bootstrap_response.status_code == 200
    assert {"en", "cs"}.issubset(bootstrap_response.json["translations"])