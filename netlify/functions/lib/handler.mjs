import { createHash, timingSafeEqual } from "node:crypto";
import {
  buildReportOptions, buildTrip, departmentSummary, formatCents, sumCents,
  ticketLabel, todayInPrague, userMonthTrips, validMonth,
} from "./core.mjs";
import { buildDepartmentReportPdf, buildUserReportPdf } from "./pdf.mjs";

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });

const slug = (value) =>
  String(value).normalize("NFKD").replace(/[^\x00-\x7f]/g, "").replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-|-$/g, "").toLowerCase() || "export";

const pdfResponse = (bytes, filename) =>
  new Response(bytes, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });

const pickLanguage = (translations, requested) => (requested in translations ? requested : "en");
const displayDate = (iso) => iso.split("-").reverse().join(".");

/**
 * Builds the request handler. `store` must provide `list(): Promise<Trip[]>` and `add(trip)`.
 * Keeping storage injectable lets the same code run on Netlify Blobs and in tests.
 */
export function createHandler({
  store, users, tickets, translations,
  getDeletePassword = () => process.env.DELETE_PASSWORD,
}) {
  const digest = (value) => createHash("sha256").update(String(value)).digest();

  /** null = allowed, otherwise the error Response. Fails closed when no password is configured. */
  async function checkDeleteAccess(request) {
    const expected = getDeletePassword();
    if (!expected) return json({ error: "delete_not_configured" }, 503);
    if (timingSafeEqual(digest(request.headers.get("x-delete-password") ?? ""), digest(expected))) return null;
    await new Promise((resolve) => setTimeout(resolve, 600)); // slows down password guessing
    return json({ error: "invalid_password" }, 401);
  }

  return async function handler(request) {
    const { pathname } = new URL(request.url);
    const route = pathname.replace(/\/+$/, "");
    const body = async () => (await request.json().catch(() => null)) ?? {};

    try {
      if (request.method === "GET" && route === "/api/bootstrap") {
        const trips = await store.list();
        trips.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
        return json({
          translations,
          tickets,
          users: users.map(({ name, email, department }) => ({ name, email, department })),
          trips,
          ...buildReportOptions(trips),
          today: todayInPrague(),
        });
      }

      if (request.method === "POST" && route === "/api/trips") {
        const result = buildTrip(await body(), { users, tickets });
        if (result.error) return json({ error: result.error }, 400);
        await store.add(result.trip);
        return json({ message: "saved_message", trip: result.trip });
      }

      if (request.method === "POST" && route === "/api/reports/user") {
        const payload = await body();
        const lang = pickLanguage(translations, String(payload.language ?? ""));
        const month = String(payload.month ?? "");
        const email = String(payload.email ?? "");
        if (!email || !validMonth(month)) return json({ error: "invalid_report_selection" }, 400);
        const trips = userMonthTrips(await store.list(), email, month);
        if (!trips.length) return json({ error: "report_not_found" }, 404);
        const user = users.find((item) => item.email.toLowerCase() === email.toLowerCase())
          ?? { name: trips[0].name, email: trips[0].email, department: trips[0].department };
        const totalCents = sumCents(trips);
        const bytes = await buildUserReportPdf({
          text: translations[lang],
          month, user, totalCents,
          trips: trips.map((trip) => ({ ...trip, ticket: ticketLabel(trip, tickets, lang) })), exportDate: displayDate(todayInPrague()),
        });
        return pdfResponse(bytes, `${slug(user.name)}_${month}_${formatCents(totalCents).replace(".", "-")}.pdf`);
      }

      if (request.method === "POST" && route === "/api/reports/department") {
        const payload = await body();
        const month = String(payload.month ?? "");
        const department = String(payload.department ?? "");
        if (!department || !validMonth(month)) return json({ error: "invalid_report_selection" }, 400);
        const summary = departmentSummary(await store.list(), department, month);
        if (!summary.employees.length) return json({ error: "report_not_found" }, 404);
        const bytes = await buildDepartmentReportPdf({
          text: translations[pickLanguage(translations, payload.language)],
          department, month, summary, exportDate: displayDate(todayInPrague()),
        });
        return pdfResponse(bytes, `${slug(department)}_${month}_${formatCents(summary.totalCents).replace(".", "-")}.pdf`);
      }

      if (request.method === "POST" && route === "/api/delete/login") {
        return (await checkDeleteAccess(request)) ?? json({ message: "ok" });
      }

      if (request.method === "POST" && route === "/api/trips/delete") {
        const denied = await checkDeleteAccess(request);
        if (denied) return denied;
        const payload = await body();
        const month = String(payload.month ?? "");
        const email = payload.email === undefined ? null : String(payload.email).toLowerCase();
        if (!validMonth(month) || email === "") return json({ error: "invalid_report_selection" }, 400);
        const matching = (await store.list()).filter(
          (trip) => trip.month === month && (email === null || trip.email.toLowerCase() === email),
        );
        if (!matching.length) return json({ error: "nothing_to_delete" }, 404);
        await store.remove(matching);
        return json({ message: "deleted_message", count: matching.length });
      }

      return json({ error: "not_found" }, 404);
    } catch (error) {
      console.error("API error", error);
      return json({ error: "generic_error" }, 500);
    }
  };
}
