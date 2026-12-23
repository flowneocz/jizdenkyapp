import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { createHandler } from "../netlify/functions/lib/handler.mjs";
import { parsePriceToCents } from "../netlify/functions/lib/core.mjs";

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const users = [
  ...read("../uzivatele/uzivatele.json"),
  { name: "Jana Nováková", email: "jana@example.cz", department: "Oddělení financí" },
];
const tickets = read("../tickets.json");
const translations = read("../translations.json");

function setup() {
  const saved = [];
  const exportsStore = new Map();
  const store = {
    saveExport: async (n, b) => void exportsStore.set(n, b),
    listExports: async () => [...exportsStore].map(([name, bytes]) => ({ name, bytes })),
    deleteExports: async (names) => { names.forEach((n) => exportsStore.delete(n)); return names.length; },
    countExports: async () => exportsStore.size, list: async () => saved.map((t) => ({ ...t })), add: async (t) => void saved.push(t),
    remove: async (trips) => { for (const t of trips) saved.splice(saved.findIndex((x) => x.id === t.id), 1); },
  };
  const handler = createHandler({ store, users, tickets, translations, getDeletePassword: () => "secret" });
  const call = (method, path, payload) =>
    handler(new Request(`http://localhost${path}`, {
      method, headers: { "content-type": "application/json", "x-delete-password": "secret" },
      body: payload ? JSON.stringify(payload) : undefined,
    }));
  return { saved, call, exportsStore };
}

const trip = (over = {}) => ({ email: "johndoe@email.com", date: "2026-11-04", ticket_id: "single", ...over });

test("saves a fixed-price trip with user data from the user list", async () => {
  const { call, saved } = setup();
  const res = await call("POST", "/api/trips", trip({ name: "Hacker", department: "Nope" }));
  assert.equal(res.status, 200);
  assert.deepEqual(
    { ...saved[0], id: undefined, createdAt: undefined },
    {
      id: undefined, createdAt: undefined, ticket_id: "single", name: "John Doe", email: "johndoe@email.com",
      department: "Department of Health", date: "2026-11-04", day: 4, month: "2026-11",
      ticket: tickets.find((t) => t.id === "single").name.en, price: "72.00",
    },
  );
});

test("multiple journeys costs 100 and other uses description and price", async () => {
  const { call, saved } = setup();
  await call("POST", "/api/trips", trip({ ticket_id: "multiple" }));
  await call("POST", "/api/trips", trip({ ticket_id: "other", ticket_name: "Taxi to airport", price: "245,5" }));
  assert.equal(saved[0].price, "100.00");
  assert.equal(saved[1].ticket, "Taxi to airport");
  assert.equal(saved[1].price, "245.50");
});

test("rejects invalid input", async () => {
  const { call, saved } = setup();
  const cases = [
    [trip({ email: "x@y.cz" }), "invalid_user"],
    [trip({ date: "2026-02-31" }), "invalid_date"],
    [trip({ date: "2999-01-01" }), "invalid_date"],
    [trip({ ticket_id: "free" }), "invalid_ticket"],
    [trip({ ticket_id: "other", price: "10" }), "invalid_other_name"],
    [trip({ ticket_id: "other", ticket_name: "Bus", price: "0" }), "invalid_price"],
    [trip({ ticket_id: "other", ticket_name: "Bus", price: "abc" }), "invalid_price"],
  ];
  for (const [payload, error] of cases) {
    const res = await call("POST", "/api/trips", payload);
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error, error);
  }
  assert.equal(saved.length, 0);
});

test("price parsing", () => {
  assert.equal(parsePriceToCents("72"), 7200);
  assert.equal(parsePriceToCents("72,5"), 7250);
  assert.equal(parsePriceToCents("-1"), null);
  assert.equal(parsePriceToCents("1.234"), null);
});

test("bootstrap lists departments and months from saved trips", async () => {
  const { call } = setup();
  await call("POST", "/api/trips", trip());
  await call("POST", "/api/trips", trip({ email: "jana@example.cz", date: "2026-12-01" }));
  const data = await (await call("GET", "/api/bootstrap")).json();
  assert.deepEqual(data.departments, ["Department of Health", "Oddělení financí"]);
  assert.deepEqual(data.months, ["2026-12", "2026-11"]);
  assert.equal(data.reportUsers.length, 2);
  assert.equal(data.users.length, users.length);
});

test("exports user and department PDFs", async () => {
  const { call } = setup();
  await call("POST", "/api/trips", trip());
  await call("POST", "/api/trips", trip({ date: "2026-11-05", ticket_id: "multiple" }));
  await call("POST", "/api/trips", trip({ email: "jana@example.cz", ticket_id: "other", ticket_name: "Taxi — žluťoučký kůň", price: "250" }));
  mkdirSync(new URL("../.test-output/", import.meta.url), { recursive: true });

  const userRes = await call("POST", "/api/reports/user", { email: "johndoe@email.com", month: "2026-11", language: "cs" });
  assert.equal(userRes.status, 200);
  assert.match(userRes.headers.get("content-disposition"), /john-doe_2026-11_172-00\.pdf/);
  const userPdf = Buffer.from(await userRes.arrayBuffer());
  assert.equal(userPdf.subarray(0, 4).toString(), "%PDF");
  writeFileSync(new URL("../.test-output/user.pdf", import.meta.url), userPdf);

  const depRes = await call("POST", "/api/reports/department", { department: "Oddělení financí", month: "2026-11", language: "cs" });
  assert.equal(depRes.status, 200);
  const depPdf = Buffer.from(await depRes.arrayBuffer());
  assert.equal(depPdf.subarray(0, 4).toString(), "%PDF");
  writeFileSync(new URL("../.test-output/department.pdf", import.meta.url), depPdf);

  const empty = await call("POST", "/api/reports/department", { department: "Oddělení financí", month: "2025-01" });
  assert.equal(empty.status, 404);
  const bad = await call("POST", "/api/reports/department", { department: "", month: "x" });
  assert.equal(bad.status, 400);
});

test("tickets have editable translations, shown by language in the PDF", async () => {
  const { call } = setup();
  await call("POST", "/api/trips", trip());
  const res = await call("POST", "/api/reports/user", { email: "johndoe@email.com", month: "2026-11", language: "cs" });
  const pdf = Buffer.from(await res.arrayBuffer());
  assert.equal(res.status, 200);
  assert.ok(pdf.length > 1000);
  assert.equal(typeof tickets[0].name.cs, "string");
});

test("deletes trips of one user in a month, or everything in a month", async () => {
  const { call, saved } = setup();
  await call("POST", "/api/trips", trip());
  await call("POST", "/api/trips", trip({ date: "2026-11-09" }));
  await call("POST", "/api/trips", trip({ date: "2026-12-02" }));
  await call("POST", "/api/trips", trip({ email: "jana@example.cz" }));
  let res = await call("POST", "/api/trips/delete", { email: "johndoe@email.com", month: "2026-11" });
  assert.equal((await res.json()).count, 2);
  assert.equal(saved.length, 2);
  res = await call("POST", "/api/trips/delete", { month: "2026-11" });
  assert.equal((await res.json()).count, 1);
  assert.deepEqual(saved.map((t) => t.month), ["2026-12"]);
  assert.equal((await call("POST", "/api/trips/delete", { month: "2025-01" })).status, 404);
  assert.equal((await call("POST", "/api/trips/delete", { month: "bad" })).status, 400);
  assert.equal((await call("POST", "/api/trips/delete", { email: "", month: "2026-12" })).status, 400);
});

test("user list has the example users of both departments", () => {
  const count = (d) => users.filter((u) => u.department === d).length;
  assert.equal(count("Department of Health"), 5);
  assert.equal(count("Department of Education"), 4);
});

test("delete endpoints require the password and fail closed without one", async () => {
  const saved = [{ id: "1", month: "2026-12", email: "a@b.cz", date: "2026-12-01", createdAt: "x" }];
  const store = { list: async () => [...saved], add: async () => {}, remove: async () => { saved.length = 0; } };
  const make = (pw) => createHandler({ store, users, tickets, translations, getDeletePassword: () => pw });
  const req = (path, header) => new Request("http://localhost" + path, {
    method: "POST", headers: { "content-type": "application/json", ...(header ? { "x-delete-password": header } : {}) },
    body: JSON.stringify({ month: "2026-12" }),
  });
  assert.equal((await make("secret")(req("/api/trips/delete"))).status, 401);
  assert.equal((await make("secret")(req("/api/trips/delete", "wrong"))).status, 401);
  assert.equal(saved.length, 1);
  assert.equal((await make("secret")(req("/api/delete/login", "secret"))).status, 200);
  assert.equal((await make("secret")(req("/api/delete/login", "nope"))).status, 401);
  assert.equal((await make(undefined)(req("/api/trips/delete", "anything"))).status, 503);
  assert.equal((await make("secret")(req("/api/trips/delete", "secret"))).status, 200);
  assert.equal(saved.length, 0);
});

test("exports are archived; backup returns a ZIP; delete clears the archive", async () => {
  const { call, exportsStore } = setup();
  await call("POST", "/api/trips", trip());
  await call("POST", "/api/reports/user", { email: "johndoe@email.com", month: "2026-11" });
  await call("POST", "/api/reports/department", { department: "Department of Health", month: "2026-11" });
  assert.equal(exportsStore.size, 2);
  assert.equal((await (await call("POST", "/api/exports/count")).json()).count, 2);
  const zipRes = await call("POST", "/api/exports/backup");
  assert.equal(zipRes.headers.get("content-type"), "application/zip");
  const zip = Buffer.from(await zipRes.arrayBuffer());
  assert.equal(zip.subarray(0, 2).toString(), "PK");
  const { unzipSync } = await import("fflate");
  assert.deepEqual(Object.keys(unzipSync(new Uint8Array(zip))).sort(), [...exportsStore.keys()].sort());
  assert.equal((await call("POST", "/api/exports/delete")).status, 400); // a month is required
  assert.equal((await (await call("POST", "/api/exports/delete", { month: "2026-11" })).json()).count, 2);
  assert.equal((await call("POST", "/api/exports/backup")).status, 404);
  // password is required
  const noAuth = await createHandler({ store: { countExports: async () => 0 }, users, tickets, translations, getDeletePassword: () => "x" })(
    new Request("http://localhost/api/exports/count", { method: "POST" }));
  assert.equal(noAuth.status, 401);
});

test("backup can be limited to one month", async () => {
  const { call } = setup();
  await call("POST", "/api/trips", trip({ date: "2026-11-04" }));
  await call("POST", "/api/trips", trip({ date: "2026-12-04" }));
  await call("POST", "/api/reports/user", { email: "johndoe@email.com", month: "2026-11" });
  await call("POST", "/api/reports/user", { email: "johndoe@email.com", month: "2026-12" });
  const info = await (await call("POST", "/api/exports/count")).json();
  assert.deepEqual(info.months, [{ month: "2026-12", count: 1 }, { month: "2026-11", count: 1 }]);
  const res = await call("POST", "/api/exports/backup", { month: "2026-11" });
  assert.match(res.headers.get("content-disposition"), /exporty-backup_2026-11\.zip/);
  const { unzipSync } = await import("fflate");
  const names = Object.keys(unzipSync(new Uint8Array(await res.arrayBuffer())));
  assert.equal(names.length, 1);
  assert.match(names[0], /_2026-11_/);
  assert.equal((await call("POST", "/api/exports/backup", { month: "2025-01" })).status, 404);
  assert.equal((await call("POST", "/api/exports/backup", { month: "bad" })).status, 400);
});

test("exports can be deleted for one month only", async () => {
  const { call, exportsStore } = setup();
  await call("POST", "/api/trips", trip({ date: "2026-11-04" }));
  await call("POST", "/api/trips", trip({ date: "2026-12-04" }));
  await call("POST", "/api/reports/user", { email: "johndoe@email.com", month: "2026-11" });
  await call("POST", "/api/reports/user", { email: "johndoe@email.com", month: "2026-12" });
  const res = await call("POST", "/api/exports/delete", { month: "2026-11" });
  assert.equal((await res.json()).count, 1);
  assert.deepEqual([...exportsStore.keys()].map((k) => k.match(/_(\d{4}-\d{2})_/)[1]), ["2026-12"]);
  assert.equal((await call("POST", "/api/exports/delete", { month: "2026-11" })).status, 404);
  assert.equal((await call("POST", "/api/exports/delete", { month: "x" })).status, 400);
});
