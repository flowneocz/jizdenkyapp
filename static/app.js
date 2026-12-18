const languageSelect = document.querySelector("#language-select");
const tripForm = document.querySelector("#trip-form");
const reportForm = document.querySelector("#report-form");
const userSelect = document.querySelector("#report-user");
const monthSelect = document.querySelector("#report-month");
const ticketSelect = document.querySelector("#ticket");
let state;
let language = localStorage.getItem("trip-ledger-language") || "en";

const labels = {
  "app-subtitle": "app_subtitle",
  "language-label": "language_label",
  "local-records": "local_records",
  "brand-name": "app_title",
  "page-title": "app_title",
  "entry-kicker": "entry_kicker",
  "report-kicker": "report_kicker",
  "archive-kicker": "archive_kicker",
  "footer-brand": "footer_brand",
  "footer-local": "footer_local",
  "entry-tab": "entry_tab",
  "report-tab": "report_tab",
  "entry-heading": "entry_heading",
  "entry-description": "entry_description",
  "name-label": "name_label",
  "email-label": "email_label",
  "date-label": "date_label",
  "ticket-label": "ticket_label",
  "save-trip": "save_trip",
  "report-heading": "report_heading",
  "report-description": "report_description",
  "user-label": "user_label",
  "month-label": "month_label",
  "generate-report": "generate_report",
  "recent-heading": "recent_heading",
  "trip-date-heading": "trip_date",
  "trip-ticket-heading": "trip_ticket",
  "trip-price-heading": "trip_price",
  "empty-state": "no_trips",
};

function text(key) {
  return state.translations[language][key] || state.translations.en[key] || key;
}

function setStatus(element, message, isError = false) {
  element.textContent = message;
  element.classList.toggle("is-error", isError);
}

function applyLanguage() {
  document.documentElement.lang = language;
  document.title = text("app_title");
  languageSelect.value = language;
  for (const [id, key] of Object.entries(labels)) {
    const element = document.getElementById(id);
    if (element) element.textContent = text(key);
  }
  document.querySelector("#trip-user-heading").textContent = text("user_label");
  document
    .querySelector(".brand")
    .setAttribute("aria-label", text("app_title"));
  document
    .querySelector("nav.tabs")
    .setAttribute("aria-label", text("app_title"));
  populateTickets();
  populateUsers();
  renderTrips();
}

function populateTickets() {
  const selected = ticketSelect.value;
  ticketSelect.replaceChildren();
  for (const ticket of state.tickets) {
    const option = document.createElement("option");
    option.value = ticket.id;
    option.textContent = `${ticket.name} · ${Number(ticket.price).toFixed(2)} CZK`;
    ticketSelect.append(option);
  }
  if ([...ticketSelect.options].some((option) => option.value === selected))
    ticketSelect.value = selected;
}

function populateUsers() {
  const selectedUser = userSelect.value;
  userSelect.replaceChildren();
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = text("select_user");
  userSelect.append(placeholder);
  for (const user of state.users) {
    const option = document.createElement("option");
    option.value = user.user_id;
    option.textContent = `${user.name} · ${user.email}`;
    userSelect.append(option);
  }
  if ([...userSelect.options].some((option) => option.value === selectedUser))
    userSelect.value = selectedUser;
  populateMonths();
}

function populateMonths() {
  const user = state.users.find((item) => item.user_id === userSelect.value);
  const selectedMonth = monthSelect.value;
  monthSelect.replaceChildren();
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = text("select_month");
  monthSelect.append(placeholder);
  for (const month of user?.months || []) {
    const option = document.createElement("option");
    option.value = month;
    option.textContent = month;
    monthSelect.append(option);
  }
  monthSelect.disabled = !user;
  if ([...monthSelect.options].some((option) => option.value === selectedMonth))
    monthSelect.value = selectedMonth;
}

function renderTrips() {
  const trips = state.records.flatMap((record) =>
    record.trips.map((trip) => ({ ...trip, name: record.name })),
  );
  trips.sort((first, second) => second.date.localeCompare(first.date));
  const tbody = document.querySelector("#trip-list");
  tbody.replaceChildren();
  for (const trip of trips.slice(0, 12)) {
    const row = document.createElement("tr");
    for (const value of [
      trip.date,
      trip.name,
      trip.ticket,
      `${Number(trip.price).toFixed(2)} CZK`,
    ]) {
      const cell = document.createElement("td");
      cell.textContent = value;
      row.append(cell);
    }
    row.lastElementChild.className = "numeric";
    tbody.append(row);
  }
  document.querySelector("#record-count").textContent = String(trips.length);
  document.querySelector("#empty-state").hidden = trips.length > 0;
}

async function refreshData() {
  const response = await fetch("/api/bootstrap");
  if (!response.ok) throw new Error("bootstrap");
  state = await response.json();
  document.querySelector("#trip-date").max = state.today;
  applyLanguage();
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
  });
  tab.addEventListener("keydown", (event) => {
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      const tabs = [...document.querySelectorAll(".tab")];
      tabs[
        (tabs.indexOf(tab) +
          (event.key === "ArrowRight" ? 1 : -1) +
          tabs.length) %
          tabs.length
      ].click();
      document.querySelector(".tab.is-active").focus();
    }
  });
});

languageSelect.addEventListener("change", () => {
  language = languageSelect.value;
  localStorage.setItem("trip-ledger-language", language);
  applyLanguage();
});

userSelect.addEventListener("change", populateMonths);

tripForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const status = document.querySelector("#entry-status");
  setStatus(status, "");
  const form = new FormData(tripForm);
  try {
    const response = await fetch("/api/trips", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.fromEntries(form)),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "generic_error");
    const previousUser = userSelect.value;
    await refreshData();
    userSelect.value = previousUser || result.user_id;
    populateMonths();
    setStatus(status, text("saved_message"));
    tripForm.querySelector('input[name="date"]').value = "";
  } catch (error) {
    setStatus(status, text(error.message), true);
  }
});

reportForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const status = document.querySelector("#report-status");
  setStatus(status, "");
  try {
    const response = await fetch("/api/reports", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        user_id: userSelect.value,
        month: monthSelect.value,
        language,
      }),
    });
    if (!response.ok) {
      const result = await response.json();
      throw new Error(result.error || "generic_error");
    }
    const blob = await response.blob();
    const disposition = response.headers.get("Content-Disposition") || "";
    const filename =
      disposition.match(/filename="?([^";]+)"?/i)?.[1] || "trip-summary.pdf";
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
    URL.revokeObjectURL(link.href);
    setStatus(status, text("report_ready"));
  } catch (error) {
    setStatus(status, text(error.message), true);
  }
});

refreshData().catch(() => {
  document.querySelector("#empty-state").textContent =
    "Could not load local trip records.";
});
