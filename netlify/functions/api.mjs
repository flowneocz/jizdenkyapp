import users from "../../uzivatele/uzivatele.json" with { type: "json" };
import tickets from "../../tickets.json" with { type: "json" };
import translations from "../../translations.json" with { type: "json" };
import { createHandler } from "./lib/handler.mjs";
import { createBlobStore } from "./lib/blob-store.mjs";

let handler;

export default async (request) => {
  // Created lazily so that a configuration problem is reported as a JSON error, not a crash on load.
  handler ??= createHandler({ store: createBlobStore(), users, tickets, translations });
  return handler(request);
};

export const config = { path: "/api/*" };
