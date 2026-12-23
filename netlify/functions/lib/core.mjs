// Pure business logic (no I/O) so it can be unit-tested without Netlify.

export const OTHER_TICKET_ID = "other";
const MAX_PRICE_CENTS = 10_000_000; // 100 000 CZK sanity limit

/** "72", "72.00", "72,5" -> integer cents, or null when invalid / not positive. */
export function parsePriceToCents(value) {
  const text = String(value ?? "").trim().replace(/\s/g, "").replace(",", ".");
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return cents > 0 && cents <= MAX_PRICE_CENTS ? cents : null;
}

export function formatCents(cents) {
  return (cents / 100).toFixed(2);
}

export function todayInPrague(now = new Date()) {
  // en-CA gives YYYY-MM-DD
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Prague" }).format(now);
}

function isRealDate(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const parsed = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === iso;
}

/**
 * Validate a submitted trip and turn it into the record that is stored.
 * The name, e-mail and department always come from the server-side user list.
 * Returns { trip } or { error } where error is a translation key.
 */
export function buildTrip(payload, { users, tickets, now = new Date() }) {
  const email = String(payload?.email ?? "").trim().toLowerCase();
  const user = users.find((item) => item.email.toLowerCase() === email);
  if (!user) return { error: "invalid_user" };

  const date = String(payload?.date ?? "");
  if (!isRealDate(date) || date > todayInPrague(now)) return { error: "invalid_date" };

  const ticketId = String(payload?.ticket_id ?? "");
  let ticketName;
  let cents;
  if (ticketId === OTHER_TICKET_ID) {
    ticketName = String(payload?.ticket_name ?? "").trim();
    if (!ticketName || ticketName.length > 120) return { error: "invalid_other_name" };
    cents = parsePriceToCents(payload?.price);
    if (cents === null) return { error: "invalid_price" };
  } else {
    const ticket = tickets.find((item) => item.id === ticketId);
    if (!ticket) return { error: "invalid_ticket" };
    ticketName = typeof ticket.name === "string" ? ticket.name : ticket.name.en;
    cents = parsePriceToCents(ticket.price);
  }

  return {
    trip: {
      id: crypto.randomUUID(),
      name: user.name,
      email: user.email,
      department: user.department,
      date,
      day: Number(date.slice(8, 10)),
      month: date.slice(0, 7),
      ticket_id: ticketId,
      ticket: ticketName,
      price: formatCents(cents),
      createdAt: now.toISOString(),
    },
  };
}

const byText = (a, b) => a.localeCompare(b, "cs", { sensitivity: "base" });

/** Everything the dropdowns on the main page need, derived from the saved trips. */
export function buildReportOptions(trips) {
  const departments = [...new Set(trips.map((trip) => trip.department))].sort(byText);
  const months = [...new Set(trips.map((trip) => trip.month))].sort().reverse();
  const userMap = new Map();
  for (const trip of trips) {
    const entry = userMap.get(trip.email) ?? { email: trip.email, name: trip.name, months: new Set() };
    entry.months.add(trip.month);
    userMap.set(trip.email, entry);
  }
  const reportUsers = [...userMap.values()]
    .map((entry) => ({ ...entry, months: [...entry.months].sort().reverse() }))
    .sort((a, b) => byText(a.name, b.name));
  return { departments, months, reportUsers };
}

export function validMonth(value) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(value ?? ""));
}

const cents = (trip) => parsePriceToCents(trip.price) ?? 0;

export function userMonthTrips(trips, email, month) {
  const wanted = String(email ?? "").toLowerCase();
  return trips
    .filter((trip) => trip.email.toLowerCase() === wanted && trip.month === month)
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
}

/** Per-employee totals for one department and month. */
export function departmentSummary(trips, department, month) {
  const rows = new Map();
  for (const trip of trips) {
    if (trip.department !== department || trip.month !== month) continue;
    const row = rows.get(trip.email) ?? { name: trip.name, email: trip.email, count: 0, cents: 0 };
    row.count += 1;
    row.cents += cents(trip);
    rows.set(trip.email, row);
  }
  const employees = [...rows.values()].sort((a, b) => byText(a.name, b.name));
  return {
    employees,
    totalCount: employees.reduce((sum, row) => sum + row.count, 0),
    totalCents: employees.reduce((sum, row) => sum + row.cents, 0),
  };
}

export function sumCents(trips) {
  return trips.reduce((sum, trip) => sum + cents(trip), 0);
}

/** Ticket label in the requested language; custom ("other") tickets keep their own description. */
export function ticketLabel(trip, tickets, language) {
  const ticket = tickets.find((item) => item.id === trip.ticket_id);
  if (!ticket || typeof ticket.name === "string") return trip.ticket;
  return ticket.name[language] || ticket.name.en || trip.ticket;
}

export function userMonthCount(trips, email, month) {
  return userMonthTrips(trips, email, month).length;
}
