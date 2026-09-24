import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * Tiny response cache for data that's the same for every user and rarely
 * changes — the HAIN recipe dataset. Keeps results in memory, and optionally
 * on disk so they survive app restarts. Never use it for per-user data
 * (feed, pantry, suggestions): that would leak between accounts.
 *
 * Bump CACHE_VERSION after re-seeding recipes or changing a response shape
 * to drop everything cached before.
 */
const CACHE_VERSION = 1;
const STORAGE_PREFIX = `@hain_cache_v${CACHE_VERSION}:`;

type Entry<T> = { value: T; expiresAt: number };

const memory = new Map<string, Entry<unknown>>();
const inFlight = new Map<string, Promise<unknown>>();
const MAX_MEMORY_ENTRIES = 300;

function remember<T>(key: string, value: T, ttlMs: number) {
  if (memory.size >= MAX_MEMORY_ENTRIES) memory.delete(memory.keys().next().value as string);
  memory.set(key, { value, expiresAt: Date.now() + ttlMs });
}

/**
 * Returns the cached value for `key` if still fresh; otherwise runs `fetcher`
 * once (concurrent callers share the same request) and caches the result.
 */
export async function cached<T>(
  key: string,
  fetcher: () => Promise<T>,
  { ttlMs, persist = false }: { ttlMs: number; persist?: boolean },
): Promise<T> {
  const hit = memory.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.value as T;

  if (persist) {
    try {
      const raw = await AsyncStorage.getItem(STORAGE_PREFIX + key);
      if (raw) {
        const stored = JSON.parse(raw) as Entry<T>;
        if (stored.expiresAt > Date.now()) {
          memory.set(key, stored);
          return stored.value;
        }
        AsyncStorage.removeItem(STORAGE_PREFIX + key).catch(() => {});
      }
    } catch {
      // Storage unavailable — fall through to the network.
    }
  }

  const pending = inFlight.get(key);
  if (pending) return pending as Promise<T>;

  const request = fetcher()
    .then((value) => {
      remember(key, value, ttlMs);
      if (persist) {
        AsyncStorage.setItem(
          STORAGE_PREFIX + key,
          JSON.stringify({ value, expiresAt: Date.now() + ttlMs }),
        ).catch(() => {});
      }
      return value;
    })
    .finally(() => inFlight.delete(key));

  inFlight.set(key, request);
  return request;
}

/** Drops cached entries whose key starts with `prefix` (memory and disk). */
export async function invalidateCache(prefix: string) {
  for (const key of [...memory.keys()]) if (key.startsWith(prefix)) memory.delete(key);
  try {
    const keys = await AsyncStorage.getAllKeys();
    const mine = keys.filter((k) => k.startsWith(STORAGE_PREFIX + prefix));
    if (mine.length) await AsyncStorage.multiRemove(mine);
  } catch {
    // ignore
  }
}
