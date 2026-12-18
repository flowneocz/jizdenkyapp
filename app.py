from __future__ import annotations

import hashlib
import json
import os
import re
import tempfile
import unicodedata
from datetime import date
from decimal import Decimal, InvalidOperation
from pathlib import Path
from xml.sax.saxutils import escape

from flask import Flask, jsonify, render_template, request, send_file
from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT, TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle


ROOT_DIR = Path(__file__).resolve().parent
USER_DIR = ROOT_DIR / "uzivatele"
EXPORT_DIR = ROOT_DIR / "exporty"
TICKETS_FILE = ROOT_DIR / "tickets.json"
TRANSLATIONS_FILE = ROOT_DIR / "translations.json"

app = Flask(__name__)


def read_json(path: Path):
    with path.open(encoding="utf-8") as file:
        return json.load(file)


def write_json_atomic(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    handle, temporary_path = tempfile.mkstemp(dir=path.parent, suffix=".tmp")
    try:
        with os.fdopen(handle, "w", encoding="utf-8") as file:
            json.dump(payload, file, ensure_ascii=False, indent=2)
            file.write("\n")
        os.replace(temporary_path, path)
    except Exception:
        Path(temporary_path).unlink(missing_ok=True)
        raise


def safe_slug(value: str) -> str:
    normalized = unicodedata.normalize("NFKD", value)
    ascii_value = normalized.encode("ascii", "ignore").decode("ascii")
    return re.sub(r"[^a-zA-Z0-9]+", "-", ascii_value).strip("-").lower() or "user"


def user_key(name: str, email: str) -> str:
    email_hash = hashlib.sha256(email.strip().lower().encode("utf-8")).hexdigest()[:10]
    return f"{safe_slug(name)}-{email_hash}"


def month_file(key: str, month: str) -> Path:
    return USER_DIR / f"{key}_{month}.json"


def load_user_records() -> list[dict]:
    USER_DIR.mkdir(parents=True, exist_ok=True)
    records = []
    for path in sorted(USER_DIR.glob("*.json")):
        try:
            record = read_json(path)
        except (OSError, json.JSONDecodeError):
            continue
        record["user_id"] = path.name.rsplit("_", 1)[0]
        records.append(record)
    return records


def validate_month(value: str) -> bool:
    return bool(re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", value or ""))


def load_ticket(ticket_id: str) -> dict | None:
    for ticket in read_json(TICKETS_FILE):
        if ticket.get("id") == ticket_id:
            return ticket
    return None


def register_pdf_font() -> str:
    font_name = "AppSans"
    if font_name not in pdfmetrics.getRegisteredFontNames():
        candidates = [
            Path("C:/Windows/Fonts/arial.ttf"),
            Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"),
            Path(__import__("reportlab").__file__).parent / "fonts" / "Vera.ttf",
        ]
        font_path = next((candidate for candidate in candidates if candidate.exists()), None)
        if font_path:
            pdfmetrics.registerFont(TTFont(font_name, str(font_path)))
            pdfmetrics.registerFontFamily(font_name, normal=font_name, bold=font_name)
            return font_name
        return "Helvetica"
    return font_name


def build_pdf(record: dict, language: str, output_path: Path) -> None:
    translations = read_json(TRANSLATIONS_FILE)
    text = translations.get(language, translations["en"])
    font_name = register_pdf_font()
    styles = getSampleStyleSheet()
    title_style = ParagraphStyle("ReportTitle", parent=styles["Title"], fontName=font_name, textColor=colors.HexColor("#172f32"), alignment=TA_LEFT)
    body_style = ParagraphStyle("ReportBody", parent=styles["BodyText"], fontName=font_name, fontSize=9, leading=13)
    right_style = ParagraphStyle("ReportRight", parent=body_style, alignment=TA_RIGHT)

    document = SimpleDocTemplate(
        str(output_path), pagesize=A4,
        rightMargin=18 * mm, leftMargin=18 * mm,
        topMargin=18 * mm, bottomMargin=18 * mm,
        title=f"{text['report_title']} - {record['month']}",
    )
    content = [
        Paragraph(escape(text["report_title"]), title_style),
        Spacer(1, 3 * mm),
        Paragraph(f"<b>{escape(text['month_label'])}:</b> {escape(record['month'])}", body_style),
        Paragraph(f"<b>{escape(text['user_label'])}:</b> {escape(record['name'])}", body_style),
        Paragraph(f"<b>{escape(text['email_label_pdf'])}:</b> {escape(record['email'])}", body_style),
        Spacer(1, 8 * mm),
    ]
    rows = [[text["date_label_pdf"], text["ticket_label_pdf"], text["price_label"]]]
    total = Decimal("0.00")
    for trip in sorted(record.get("trips", []), key=lambda item: (item["date"], item["ticket"])):
        price = Decimal(str(trip["price"]))
        total += price
        rows.append([trip["date"], trip["ticket"], f"{price:.2f} CZK"])
    rows.append(["", text["total_label"], f"{total:.2f} CZK"])

    table = Table(rows, colWidths=[35 * mm, 95 * mm, 42 * mm], repeatRows=1, hAlign="LEFT")
    table.setStyle(TableStyle([
        ("FONTNAME", (0, 0), (-1, -1), font_name),
        ("FONTSIZE", (0, 0), (-1, -1), 9),
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#e8efed")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.HexColor("#172f32")),
        ("FONTNAME", (0, 0), (-1, 0), font_name),
        ("ALIGN", (2, 1), (2, -1), "RIGHT"),
        ("ALIGN", (1, -1), (-1, -1), "RIGHT"),
        ("BACKGROUND", (0, -1), (-1, -1), colors.HexColor("#f4f6f4")),
        ("LINEBELOW", (0, 0), (-1, 0), 0.7, colors.HexColor("#a8b8b2")),
        ("LINEABOVE", (0, -1), (-1, -1), 0.7, colors.HexColor("#a8b8b2")),
        ("LEFTPADDING", (0, 0), (-1, -1), 7),
        ("RIGHTPADDING", (0, 0), (-1, -1), 7),
        ("TOPPADDING", (0, 0), (-1, -1), 7),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
    ]))
    content.extend([table, Spacer(1, 4 * mm), Paragraph(f"{text['trip_count_label']}: {len(record.get('trips', []))}", right_style)])
    document.build(content)


@app.get("/")
def index():
    return render_template("index.html")


@app.get("/api/bootstrap")
def bootstrap():
    users_by_id = {}
    for record in load_user_records():
        user = users_by_id.setdefault(record["user_id"], {
            "user_id": record["user_id"], "name": record["name"],
            "email": record["email"], "months": [],
        })
        user["months"].append(record["month"])
    return jsonify({
        "tickets": read_json(TICKETS_FILE),
        "translations": read_json(TRANSLATIONS_FILE),
        "users": sorted(users_by_id.values(), key=lambda user: user["name"].casefold()),
        "records": load_user_records(),
        "today": date.today().isoformat(),
    })


@app.post("/api/trips")
def save_trip():
    payload = request.get_json(silent=True) or {}
    name = str(payload.get("name", "")).strip()
    email = str(payload.get("email", "")).strip()
    trip_date = str(payload.get("date", ""))
    ticket_id = str(payload.get("ticket_id", ""))
    if not name or len(name) > 120:
        return jsonify(error="invalid_name"), 400
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email) or len(email) > 254:
        return jsonify(error="invalid_email"), 400
    try:
        parsed_date = date.fromisoformat(trip_date)
    except ValueError:
        return jsonify(error="invalid_date"), 400
    ticket = load_ticket(ticket_id)
    if not ticket:
        return jsonify(error="invalid_ticket"), 400

    month = parsed_date.strftime("%Y-%m")
    key = user_key(name, email)
    path = month_file(key, month)
    if path.exists():
        record = read_json(path)
        if record["email"].lower() != email.lower():
            return jsonify(error="user_conflict"), 409
    else:
        record = {"name": name, "email": email, "month": month, "trips": []}
    record["trips"].append({
        "date": parsed_date.isoformat(),
        "ticket_id": ticket["id"],
        "ticket": str(ticket["name"]),
        "price": str(Decimal(str(ticket["price"]))),
    })
    write_json_atomic(path, record)
    return jsonify(message="trip_saved", user_id=key, month=month, trip_count=len(record["trips"]))


@app.post("/api/reports")
def export_report():
    payload = request.get_json(silent=True) or {}
    user_id = str(payload.get("user_id", ""))
    month = str(payload.get("month", ""))
    language = str(payload.get("language", "en"))
    if not re.fullmatch(r"[a-z0-9-]{1,140}", user_id) or not validate_month(month):
        return jsonify(error="invalid_report_selection"), 400
    path = month_file(user_id, month)
    if not path.is_file():
        return jsonify(error="report_not_found"), 404
    record = read_json(path)
    total = sum((Decimal(str(trip["price"])) for trip in record.get("trips", [])), Decimal("0.00"))
    total_label = f"{total:.2f}".replace(".", "-")
    filename = f"{safe_slug(record['name'])}_{month}_{total_label}.pdf"
    EXPORT_DIR.mkdir(parents=True, exist_ok=True)
    output_path = EXPORT_DIR / filename
    build_pdf(record, language if language in ("en", "cs") else "en", output_path)
    return send_file(output_path, mimetype="application/pdf", as_attachment=True, download_name=filename)


if __name__ == "__main__":
    USER_DIR.mkdir(exist_ok=True)
    EXPORT_DIR.mkdir(exist_ok=True)
    app.run(host="127.0.0.1", port=5000, debug=False)