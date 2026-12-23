const $ = (selector) => document.querySelector(selector);
const userSelect = $("#user-select");
const userMonth = $("#user-month");
const monthSelect = $("#month-select");
let state;
let password = "";
let language = "cs"; // Czech is the default
try {
  language = localStorage.getItem("trip-ledger-language") || "cs";
} catch {
  /* ignore blocked storage */
}

const labels = {
  "brand-name": "app_title",
  "language-label": "language_label",
  "back-link": "back_to_app",
  "login-heading": "delete_login_heading",
  "login-description": "delete_login_description",
  "password-label": "delete_password_label",
  "login-button": "delete_login_button",
  "logout": "delete_logout",
  "exports-heading": "exports_heading",
  "exports-description": "exports_description",
  "backup-month-button": "backup_month_button",
  "backup-month-label": "exports_month_label",
  "exports-delete": "delete_exports_button",
  "delete-exports-month-label": "exports_month_label",
  "page-title": "delete_page_title",
  "page-description": "delete_page_description",
  "delete-user-heading": "delete_user_heading",
  "delete-month-heading": "delete_month_heading",
  "user-label": "user_label",
  "user-month-label": "month_label",
  "month-label": "month_label",
  "user-delete": "delete_button",
  "month-delete": "delete_button",
};

const text = (key, values = {}) =>
  (state.translations[language]?.[key] || state.translations.en[key] || key).replace(
    /\{(\w+)\}/g,
    (_, name) => values[name] ?? "",
  );

function setStatus(element, message, isError = false) {
  element.textContent = message;
  element.classList.toggle("is-error", isError);
}

function fill(select, items, placeholder) {
  const previous = select.value;
  select.replaceChildren(new Option(placeholder, ""));
  for (const [value, label] of items) select.append(new Option(label, value));
  if ([...select.options].some((item) => item.value === previous)) select.value = previous;
}

function populate() {
  document.documentElement.lang = language;
  document.title = text("delete_page_title");
  $("#language-select").value = language;
  for (const [id, key] of Object.entries(labels)) $("#" + id).textContent = text(key);
  fill(userSelect, state.reportUsers.map((user) => [user.email, user.name]), text("select_user"));
  fill(monthSelect, state.months.map((month) => [month, month]), text("select_month"));
  populateUserMonths();
  if (password) $("#exports-count").textContent = text("exports_count", { count: exportCount });
}

function populateUserMonths() {
  const user = state.reportUsers.find((item) => item.email === userSelect.value);
  fill(userMonth, (user?.months ?? []).map((month) => [month, month]), text("select_month"));
  userMonth.disabled = !user;
}

async function load() {
  const response = await fetch("/api/bootstrap");
  if (!response.ok) throw new Error("load_error");
  state = await response.json();
  populate();
}

async function remove(payload, status, confirmKey, confirmValues) {
  setStatus(status, "");
  if (!window.confirm(text(confirmKey, confirmValues))) return;
  try {
    const response = await fetch("/api/trips/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-delete-password": password },
      body: JSON.stringify(payload),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401) signOut();
      throw new Error(result.error || "generic_error");
    }
    await load();
    setStatus(status, text("deleted_message", { count: result.count }));
  } catch (error) {
    setStatus(status, text(error.message), true);
  }
}

$("#language-select").addEventListener("change", (event) => {
  language = event.target.value;
  try {
    localStorage.setItem("trip-ledger-language", language);
  } catch {
    /* ignore */
  }
  populate();
});
userSelect.addEventListener("change", populateUserMonths);

$("#user-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const user = state.reportUsers.find((item) => item.email === userSelect.value);
  const month = userMonth.value;
  const count = state.trips.filter((t) => t.email === user?.email && t.month === month).length;
  remove({ email: userSelect.value, month }, $("#user-status"), "delete_user_confirm", {
    name: user?.name, month, count,
  });
});

$("#month-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const month = monthSelect.value;
  const count = state.trips.filter((t) => t.month === month).length;
  remove({ month }, $("#month-status"), "delete_month_confirm", { month, count });
});

let exportCount = 0;
let exportMonths = [];

async function exportsApi(path, payload) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "x-delete-password": password, "Content-Type": "application/json" },
    body: JSON.stringify(payload ?? {}),
  });
  if (!response.ok) {
    if (response.status === 401) signOut();
    const result = await response.json().catch(() => ({}));
    throw new Error(result.error || "generic_error");
  }
  return response;
}

async function refreshExportCount() {
  try {
    const result = await (await exportsApi("/api/exports/count")).json();
    exportCount = result.count;
    exportMonths = result.months;
    for (const id of ["#backup-month-select", "#delete-month-select"]) {
      fill(
        $(id),
        exportMonths.map((item) => [item.month, `${item.month} (${item.count})`]),
        text("select_month"),
      );
    }
    $("#exports-count").textContent = text("exports_count", { count: exportCount });
  } catch (error) {
    setStatus($("#exports-status"), text(error.message), true);
  }
}

async function downloadBackup(month) {
  const status = $("#exports-status");
  setStatus(status, "");
  try {
    const response = await exportsApi("/api/exports/backup", month ? { month } : {});
    const blob = await response.blob();
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = (response.headers.get("Content-Disposition") || "").match(/filename="?([^";]+)"?/i)?.[1] || "exporty-backup.zip";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    setStatus(status, text("backup_ready"));
  } catch (error) {
    setStatus(status, text(error.message), true);
  }
}

$("#backup-month-button").addEventListener("click", () => {
  const month = $("#backup-month-select").value;
  if (!month) return setStatus($("#exports-status"), text("invalid_report_selection"), true);
  downloadBackup(month);
});

$("#exports-delete").addEventListener("click", async () => {
  const status = $("#exports-status");
  setStatus(status, "");
  const month = $("#delete-month-select").value;
  if (!month) return setStatus(status, text("invalid_report_selection"), true);
  const count = exportMonths.find((item) => item.month === month)?.count ?? 0;
  if (!window.confirm(text("delete_exports_confirm", { count, month }))) return;
  try {
    const result = await (await exportsApi("/api/exports/delete", { month })).json();
    await refreshExportCount();
    setStatus(status, text("deleted_message", { count: result.count }));
  } catch (error) {
    setStatus(status, text(error.message), true);
  }
});

function signOut() {
  password = "";
  try {
    sessionStorage.removeItem("trip-ledger-delete-password");
  } catch {
    /* ignore */
  }
  $("#delete-area").hidden = true;
  $("#login-panel").hidden = false;
  $("#password").value = "";
}

async function signIn(candidate, status) {
  setStatus(status, "");
  try {
    const response = await fetch("/api/delete/login", { method: "POST", headers: { "x-delete-password": candidate } });
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      throw new Error(result.error || "generic_error");
    }
    password = candidate;
    try {
      sessionStorage.setItem("trip-ledger-delete-password", candidate);
    } catch {
      /* ignore */
    }
    $("#login-panel").hidden = true;
    $("#delete-area").hidden = false;
    await load();
    await refreshExportCount();
    return true;
  } catch (error) {
    if (state) setStatus(status, text(error.message), true);
    else setStatus(status, error.message === "invalid_password" ? "Wrong password." : "Login failed.", true);
    return false;
  }
}

$("#login-form").addEventListener("submit", (event) => {
  event.preventDefault();
  signIn($("#password").value, $("#login-status"));
});
$("#logout").addEventListener("click", signOut);

// Translations are public; load them first so the login form can be shown in the right language.
fetch("/api/bootstrap")
  .then((response) => response.json())
  .then(async (data) => {
    state = data;
    populate();
    let saved = "";
    try {
      saved = sessionStorage.getItem("trip-ledger-delete-password") || "";
    } catch {
      /* ignore */
    }
    if (saved) await signIn(saved, $("#login-status"));
  })
  .catch(() => setStatus($("#login-status"), "Could not load the page. Please reload.", true));
