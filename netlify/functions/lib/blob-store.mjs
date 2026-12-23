import { getStore } from "@netlify/blobs";

const PREFIX = "trips/";

/**
 * Persistent storage on Netlify Blobs. Every trip is its own blob (key trips/<month>/<id>),
 * so two people saving at the same moment can never overwrite each other.
 */
export function createBlobStore() {
  const exports_ = getStore({ name: "business-trip-exports", consistency: "strong" });
  // Strong consistency: a trip is visible in the lists immediately after saving.
  const blobs = getStore({ name: "business-trips", consistency: "strong" });
  return {
    async list() {
      const { blobs: entries } = await blobs.list({ prefix: PREFIX });
      const trips = [];
      for (let i = 0; i < entries.length; i += 25) {
        const batch = await Promise.all(entries.slice(i, i + 25).map((entry) => blobs.get(entry.key, { type: "json" })));
        trips.push(...batch.filter(Boolean));
      }
      return trips;
    },
    async add(trip) {
      await blobs.setJSON(`${PREFIX}${trip.month}/${trip.id}`, trip);
    },
    async remove(trips) {
      await Promise.all(trips.map((trip) => blobs.delete(`${PREFIX}${trip.month}/${trip.id}`)));
    },
    /** Exported PDFs are kept as the "exporty" archive: Netlify has no writable disk, so Blobs plays that role. */
    async saveExport(name, bytes) {
      await exports_.set(name, bytes);
    },
    async listExports() {
      const { blobs: entries } = await exports_.list();
      const files = [];
      for (const entry of entries) {
        const data = await exports_.get(entry.key, { type: "arrayBuffer" });
        if (data) files.push({ name: entry.key, bytes: new Uint8Array(data) });
      }
      return files;
    },
    async clearExports() {
      const { blobs: entries } = await exports_.list();
      await Promise.all(entries.map((entry) => exports_.delete(entry.key)));
      return entries.length;
    },
    async countExports() {
      return (await exports_.list()).blobs.length;
    },
  };
}
