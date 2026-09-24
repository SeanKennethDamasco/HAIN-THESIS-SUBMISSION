/**
 * Small in-memory cache with a time-to-live and a size cap. For data that's
 * the same for every user and rarely changes (the recipe dataset), so repeat
 * requests skip the database round-trip. Lives in this process only: it's
 * empty again after a restart / Render spin-down, which is fine for a cache.
 */
export function createTtlCache({ ttlMs, maxEntries = 500 }) {
  const store = new Map();

  return {
    get(key) {
      const hit = store.get(key);
      if (!hit) return undefined;
      if (hit.expiresAt <= Date.now()) {
        store.delete(key);
        return undefined;
      }
      // Refresh recency so the size cap evicts the least recently used.
      store.delete(key);
      store.set(key, hit);
      return hit.value;
    },
    set(key, value) {
      if (store.size >= maxEntries) store.delete(store.keys().next().value);
      store.set(key, { value, expiresAt: Date.now() + ttlMs });
    },
    clear() {
      store.clear();
    },
  };
}
