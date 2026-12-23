import { PDFDocument, rgb } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { boldBase64, regularBase64 } from "./fonts.mjs";
import { formatCents } from "./core.mjs";

const PAGE = { width: 595.28, height: 841.89 }; // A4 in points
const MARGIN = 51;
const INK = rgb(0.09, 0.18, 0.2);
const MUTED = rgb(0.42, 0.47, 0.45);
const LINE = rgb(0.66, 0.72, 0.7);
const HEAD_BG = rgb(0.91, 0.94, 0.93);
const TOTAL_BG = rgb(0.96, 0.97, 0.96);

async function createPdf(title) {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(title);
  const regular = await pdf.embedFont(Buffer.from(regularBase64, "base64"), { subset: true });
  const bold = await pdf.embedFont(Buffer.from(boldBase64, "base64"), { subset: true });
  return { pdf, regular, bold };
}

/** Cuts text so that it fits into `width` points. */
function fit(text, font, size, width) {
  let value = String(text);
  if (font.widthOfTextAtSize(value, size) <= width) return value;
  while (value.length > 1 && font.widthOfTextAtSize(`${value}…`, size) > width) value = value.slice(0, -1);
  return `${value}…`;
}

/**
 * Minimal layout helper: a cursor moving down the page, with automatic page breaks
 * and a footer ("exported on") drawn on every page at the end.
 */
class Sheet {
  constructor({ pdf, regular, bold }, footerText) {
    Object.assign(this, { pdf, regular, bold, footerText });
    this.pages = [];
    this.newPage();
  }

  newPage() {
    this.page = this.pdf.addPage([PAGE.width, PAGE.height]);
    this.pages.push(this.page);
    this.y = PAGE.height - MARGIN;
  }

  ensure(height) {
    if (this.y - height < MARGIN + 30) this.newPage();
  }

  text(value, { x = MARGIN, size = 10, font = this.regular, color = INK, align = "left", width } = {}) {
    let left = x;
    if (align === "right") left = x + width - font.widthOfTextAtSize(String(value), size);
    this.page.drawText(String(value), { x: left, y: this.y - size, size, font, color });
  }

  title(value) {
    this.ensure(40);
    this.text(fit(value, this.bold, 20, PAGE.width - 2 * MARGIN), { size: 20, font: this.bold });
    this.y -= 34;
  }

  subtitle(value) {
    this.ensure(24);
    this.text(fit(value, this.regular, 12, PAGE.width - 2 * MARGIN), { size: 12, color: MUTED });
    this.y -= 22;
  }

  field(label, value) {
    this.ensure(18);
    this.text(`${label}:`, { font: this.bold });
    this.text(fit(value, this.regular, 10, PAGE.width - 2 * MARGIN - 110), { x: MARGIN + 110 });
    this.y -= 17;
  }

  gap(height) {
    this.y -= height;
  }

  /** columns: [{ label, width, align }]; rows: arrays of strings. totalRow is drawn highlighted. */
  table(columns, rows, totalRow) {
    const tableWidth = columns.reduce((sum, column) => sum + column.width, 0);
    const rowHeight = 24;
    const drawRow = (cells, { head = false, total = false } = {}) => {
      this.ensure(rowHeight);
      const top = this.y;
      if (head || total) {
        this.page.drawRectangle({
          x: MARGIN, y: top - rowHeight, width: tableWidth, height: rowHeight,
          color: head ? HEAD_BG : TOTAL_BG,
        });
      }
      this.page.drawLine({
        start: { x: MARGIN, y: top - rowHeight }, end: { x: MARGIN + tableWidth, y: top - rowHeight },
        thickness: head ? 0.8 : 0.4, color: LINE,
      });
      let x = MARGIN;
      const font = head || total ? this.bold : this.regular;
      columns.forEach((column, index) => {
        const inner = column.width - 14;
        const cell = fit(cells[index] ?? "", font, 9.5, inner);
        const saved = this.y;
        this.y = top - 7;
        this.text(cell, { x: x + 7, size: 9.5, font, align: column.align, width: inner });
        this.y = saved;
        x += column.width;
      });
      this.y = top - rowHeight;
    };
    drawRow(columns.map((column) => column.label), { head: true });
    rows.forEach((cells) => drawRow(cells));
    if (totalRow) drawRow(totalRow, { total: true });
  }

  async finish() {
    this.pages.forEach((page, index) => {
      page.drawLine({
        start: { x: MARGIN, y: MARGIN }, end: { x: PAGE.width - MARGIN, y: MARGIN },
        thickness: 0.5, color: LINE,
      });
      page.drawText(this.footerText, { x: MARGIN, y: MARGIN - 14, size: 8.5, font: this.regular, color: MUTED });
      const label = `${index + 1} / ${this.pages.length}`;
      page.drawText(label, {
        x: PAGE.width - MARGIN - this.regular.widthOfTextAtSize(label, 8.5), y: MARGIN - 14,
        size: 8.5, font: this.regular, color: MUTED,
      });
    });
    return this.pdf.save();
  }
}

const czk = (cents) => `${formatCents(cents)} CZK`;

/** One employee, one month: every trip listed, with user, e-mail and department. */
export async function buildUserReportPdf({ text, month, user, trips, totalCents, exportDate }) {
  const sheet = new Sheet(await createPdf(`${text.report_title} - ${month}`), `${text.exported_on}: ${exportDate}`);
  sheet.title(text.report_title);
  sheet.field(text.month_label, month);
  sheet.field(text.user_label, user.name);
  sheet.field(text.email_label_pdf, user.email);
  sheet.field(text.department_label, user.department);
  sheet.gap(16);
  sheet.table(
    [
      { label: text.date_label_pdf, width: 85 },
      { label: text.ticket_label_pdf, width: 270 },
      { label: text.price_label, width: 138, align: "right" },
    ],
    trips.map((trip) => [trip.date.split("-").reverse().join("."), trip.ticket, czk(Math.round(Number(trip.price) * 100))]),
    ["", text.total_label, czk(totalCents)],
  );
  sheet.gap(10);
  sheet.ensure(16);
  sheet.text(`${text.trip_count_label}: ${trips.length}`, { align: "right", width: PAGE.width - 2 * MARGIN });
  return sheet.finish();
}

/** One department, one month: head = department + month, list of employees, grand total, footer = export day. */
export async function buildDepartmentReportPdf({ text, department, month, summary, exportDate }) {
  const sheet = new Sheet(
    await createPdf(`${text.department_report_title} - ${department} - ${month}`),
    `${text.exported_on}: ${exportDate}`,
  );
  sheet.title(department);
  sheet.subtitle(`${text.department_report_title} · ${month}`);
  sheet.gap(10);
  sheet.table(
    [
      { label: text.employee_label, width: 185 },
      { label: text.email_label_pdf, width: 155 },
      { label: text.trips_short, width: 50, align: "right" },
      { label: text.total_label, width: 103, align: "right" },
    ],
    summary.employees.map((row) => [row.name, row.email, String(row.count), czk(row.cents)]),
    [text.department_total_label, "", String(summary.totalCount), czk(summary.totalCents)],
  );
  return sheet.finish();
}
