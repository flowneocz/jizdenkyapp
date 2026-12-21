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
  const store = { list: async () => saved.map((t) => ({ ...t })), add: async (t) => void saved.push(t) };
  const handler = createHandler({ store, users, tickets, translations });
  const call = (method, path, payload) =>
    handler(new Request(`http://localhost${path}`, {
      method, headers: { "content-type": "application/json" },
      body: payload ? JSON.stringify(payload) : undefined,
    }));
  return { saved, call };
}

const trip = (over = {}) => ({ email: "johndoe@email.com", date: "2026-11-04", ticket_id: "single", ...over });

test("saves a fixed-price trip with user data from the user list", async () => {
  const { call, saved } = setup();
  const res = await call("POST", "/api/trips", trip({ name: "Hacker", department: "Nope" }));
  assert.equal(res.status, 200);
  assert.deepEqual(
    { ...saved[0], id: undefined, createdAt: undefined },
    {
      id: undefined, createdAt: undefined, name: "John Doe", email: "johndoe@email.com",
      department: "Department of Health", date: "2026-11-04", day: 4, month: "2026-11",
      ticket: "Single journey", price: "72.00",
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
  assert.equal(data.users.length, 2);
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
