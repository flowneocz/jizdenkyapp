const $ = (selector) => document.querySelector(selector);
const languageSelect = $("#language-select");
const tripForm = $("#trip-form");
const reportForm = $("#report-form");
const departmentForm = $("#department-form");
const nameSelect = $("#name");
const ticketSelect = $("#ticket");
const userSelect = $("#report-user");
const monthSelect = $("#report-month");
const departmentSelect = $("#department-select");
const departmentMonthSelect = $("#department-month");
const OTHER = "other";

let state;
let language = "cs"; // Czech is the default
try {
  language = localStorage.getItem("trip-ledger-language") || "cs";
} catch {
  /* storage can be blocked; English is fine */
}

const labels = {
  "app-subtitle": "app_subtitle",
  "language-label": "language_label",
  "local-records": "local_records",
  "brand-name": "app_title",
  "page-title": "app_title",
  "entry-kicker": "entry_kicker",
  "report-kicker": "report_kicker",
  "department-kicker": "department_kicker",
  "archive-kicker": "archive_kicker",
  "footer-brand": "footer_brand",
  "footer-local": "footer_local",
  "entry-tab": "entry_tab",
  "report-tab": "report_tab",
  "department-tab": "department_tab",
  "entry-heading": "entry_heading",
  "entry-description": "entry_description",
  "name-label": "name_label",
  "email-label": "email_label",
  "department-label": "department_label",
  "date-label": "date_label",
  "ticket-label": "ticket_label",
  "other-name-label": "other_name_label",
  "other-price-label": "other_price_label",
  "save-trip": "save_trip",
  "report-heading": "report_heading",
  "report-description": "report_description",
  "user-label": "user_label",
  "month-label": "month_label",
  "generate-report": "generate_report",
  "department-heading": "department_heading",
  "department-description": "department_description",
  "department-select-label": "department_label",
  "department-month-label": "month_label",
  "generate-department-report": "generate_department_report",
  "recent-heading": "recent_heading",
  "trip-date-heading": "trip_date",
  "trip-user-heading": "user_label",
  "trip-department-heading": "department_label",
  "trip-ticket-heading": "trip_ticket",
  "trip-price-heading": "trip_price",
  "empty-state": "no_trips",
};

function text(key) {
  return state?.translations[language]?.[key] || state?.translations.en[key] || key;
}

function setStatus(element, message, isError = false) {
  element.textContent = message;
  element.classList.toggle("is-error", isError);
}

function ticketName(ticket) {
  return typeof ticket.name === "string" ? ticket.name : ticket.name[language] || ticket.name.en;
}

/** Fixed tickets are shown in the current language; "other" tickets keep their own description. */
function tripTicket(trip) {
  const ticket = state.tickets.find((item) => item.id === trip.ticket_id);
  return ticket ? ticketName(ticket) : trip.ticket;
}

function option(value, label) {
  const element = document.createElement("option");
  element.value = value;
  element.textContent = label;
  return element;
}

/** Re-fills a <select>, keeping the previous choice when it still exists. */
function fillSelect(select, items, placeholder) {
  const previous = select.value;
  select.replaceChildren();
  if (placeholder) select.append(option("", placeholder));
  for (const [value, label] of items) select.append(option(value, label));
  if ([...select.options].some((item) => item.value === previous)) select.value = previous;
}

function applyLanguage() {
  document.documentElement.lang = language;
  document.title = text("app_title");
  languageSelect.value = language;
  for (const [id, key] of Object.entries(labels)) {
    const element = document.getElementById(id);
    if (element) element.textContent = text(key);
  }
  // The save/generate buttons contain an arrow that is not part of the translation.
  $("#save-trip").append(" →");
  $("#generate-report").append(" ↗");
  $("#generate-department-report").append(" ↗");
  $(".brand").setAttribute("aria-label", text("app_title"));
  $("nav.tabs").setAttribute("aria-label", text("app_title"));
  populateAll();
}

/** "John Doe" -> surname "Doe", first name "John" (the last word is taken as the surname). */
function splitName(fullName) {
  const parts = fullName.trim().split(/\s+/);
  const surname = parts.length > 1 ? parts.pop() : parts[0];
  return { surname, first: parts.join(" ") };
}

function populateAll() {
  fillSelect(
    nameSelect,
    [...state.users]
      .map((user) => ({ ...user, ...splitName(user.name) }))
      .sort((a, b) => a.surname.localeCompare(b.surname, "cs") || a.first.localeCompare(b.first, "cs"))
      .map((user) => [user.email, `${user.surname}, ${user.first} (${user.department})`]),
    text("select_name"),
  );
  fillSelect(
    ticketSelect,
    [
      ...state.tickets.map((t) => [t.id, `${ticketName(t)} · ${Number(t.price).toFixed(0)} CZK`]),
      [OTHER, text("ticket_other")],
    ],
  );
  fillSelect(userSelect, state.reportUsers.map((user) => [user.email, user.name]), text("select_user"));
  fillSelect(departmentSelect, state.departments.map((d) => [d, d]), text("select_department"));
  fillSelect(departmentMonthSelect, state.months.map((m) => [m, m]), text("select_month"));
  showSelectedUser();
  showOtherFields();
  populateUserMonths();
  renderTrips();
}

function showSelectedUser() {
  const user = state.users.find((item) => item.email === nameSelect.value);
  $("#email").value = user?.email ?? "";
  $("#department").value = user?.department ?? "";
}

function showOtherFields() {
  const other = ticketSelect.value === OTHER;
  $("#other-fields").hidden = !other;
  $("#other-price-field").hidden = !other;
  $("#ticket-name").required = other;
  $("#ticket-price").required = other;
}

function populateUserMonths() {
  const user = state.reportUsers.find((item) => item.email === userSelect.value);
  fillSelect(monthSelect, (user?.months ?? []).map((m) => [m, m]), text("select_month"));
  monthSelect.disabled = !user;
}

function renderTrips() {
  const tbody = $("#trip-list");
  tbody.replaceChildren();
  for (const trip of state.trips.slice(0, 12)) {
    const row = document.createElement("tr");
    for (const value of [trip.date, trip.name, trip.department, tripTicket(trip), `${Number(trip.price).toFixed(2)} CZK`]) {
      const cell = document.createElement("td");
      cell.textContent = value;
      row.append(cell);
    }
    row.lastElementChild.className = "numeric";
    tbody.append(row);
  }
  $("#record-count").textContent = String(state.trips.length);
  $("#empty-state").hidden = state.trips.length > 0;
}

async function refreshData() {
  const response = await fetch("/api/bootstrap");
  if (!response.ok) throw new Error("load_error");
  state = await response.json();
  $("#trip-date").max = state.today;
  applyLanguage();
}

/** Calls the API; on a non-OK answer throws an Error whose message is a translation key. */
async function api(path, payload) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.error || "generic_error");
  }
  return response;
}

async function downloadPdf(path, payload, status) {
  setStatus(status, "");
  try {
    const response = await api(path, { ...payload, language });
    const blob = await response.blob();
    const disposition = response.headers.get("Content-Disposition") || "";
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = disposition.match(/filename="?([^";]+)"?/i)?.[1] || "export.pdf";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    setStatus(status, text("report_ready"));
  } catch (error) {
    setStatus(status, text(error.message), true);
  }
}

document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((item) => {
      const active = item === tab;
      item.classList.toggle("is-active", active);
      item.setAttribute("aria-selected", String(active));
      item.tabIndex = active ? 0 : -1;
    });
    document.querySelectorAll('[role="tabpanel"]').forEach((panel) => {
      const active = panel.id === tab.dataset.panel;
      panel.hidden = !active;
      panel.classList.toggle("is-visible", active);
    });
    // The saved-trips list belongs to the first two tabs only.
    $("#records-section").hidden = tab.dataset.panel === "department-panel";
  });
  tab.addEventListener("keydown", (event) => {
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      const tabs = [...document.querySelectorAll(".tab")];
      tabs[(tabs.indexOf(tab) + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length].click();
      $(".tab.is-active").focus();
    }
  });
});

languageSelect.addEventListener("change", () => {
  language = languageSelect.value;
  try {
    localStorage.setItem("trip-ledger-language", language);
  } catch {
    /* ignore */
  }
  applyLanguage();
});

nameSelect.addEventListener("change", showSelectedUser);
ticketSelect.addEventListener("change", showOtherFields);
userSelect.addEventListener("change", populateUserMonths);

tripForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const status = $("#entry-status");
  setStatus(status, "");
  const payload = Object.fromEntries(new FormData(tripForm));
  if (payload.ticket_id !== OTHER) {
    delete payload.ticket_name;
    delete payload.price;
  }
  try {
    await api("/api/trips", payload);
    const keepUser = nameSelect.value;
    await refreshData();
    nameSelect.value = keepUser;
    showSelectedUser();
    tripForm.elements.date.value = "";
    $("#ticket-name").value = "";
    $("#ticket-price").value = "";
    setStatus(status, text("saved_message"));
  } catch (error) {
    setStatus(status, text(error.message), true);
  }
});

reportForm.addEventListener("submit", (event) => {
  event.preventDefault();
  downloadPdf("/api/reports/user", { email: userSelect.value, month: monthSelect.value }, $("#report-status"));
});

departmentForm.addEventListener("submit", (event) => {
  event.preventDefault();
  downloadPdf(
    "/api/reports/department",
    { department: departmentSelect.value, month: departmentMonthSelect.value },
    $("#department-status"),
  );
});

refreshData().catch(() => {
  $("#empty-state").hidden = false;
  $("#empty-state").textContent = "Could not load the saved data. Please reload the page.";
});
