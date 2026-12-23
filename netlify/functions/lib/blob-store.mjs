import { getStore } from "@netlify/blobs";

const PREFIX = "trips/";

/**
 * Persistent storage on Netlify Blobs. Every trip is its own blob (key trips/<month>/<id>),
 * so two people saving at the same moment can never overwrite each other.
 */
export function createBlobStore() {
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
  };
}
