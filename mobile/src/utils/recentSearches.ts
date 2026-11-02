import AsyncStorage from "@react-native-async-storage/async-storage";
import { userStorageKey } from "./userStorageKey";

/**
 * Search history. Typed queries are kept as text; profiles, posts and HAIN
 * recipes the user opened from search are kept with a small preview (photo,
 * name, type) so they can be reopened directly, like Facebook's recents.
 */
export type RecentSearch =
  | { type: "query"; text: string }
  | { type: "user"; id: string; name: string; avatar?: string | null }
  | { type: "post"; id: string; title: string; image?: string | null; isRecipePost?: boolean }
  | { type: "official"; id: string; title: string; image?: string | null };

// Per account: other accounts on the same phone don't see it.
const KEY = () => userStorageKey("hain_recent_searches_v2");
const MAX_ENTRIES = 10;

export const recentSearchKey = (entry: RecentSearch) =>
  entry.type === "query" ? `query:${entry.text.toLowerCase()}` : `${entry.type}:${entry.id}`;

export async function loadRecentSearches(): Promise<RecentSearch[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY());
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((e) => e && typeof e.type === "string") : [];
  } catch {
    return [];
  }
}

export async function saveRecentSearches(entries: RecentSearch[]): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY(), JSON.stringify(entries.slice(0, MAX_ENTRIES)));
  } catch {}
}

/** Puts `entry` first, dropping any older copy of it. */
export function withRecentSearch(entries: RecentSearch[], entry: RecentSearch): RecentSearch[] {
  const key = recentSearchKey(entry);
  return [entry, ...entries.filter((e) => recentSearchKey(e) !== key)].slice(0, MAX_ENTRIES);
}

/** Adds one entry from a screen that doesn't hold the list itself. */
export async function addRecentSearch(entry: RecentSearch): Promise<void> {
  await saveRecentSearches(withRecentSearch(await loadRecentSearches(), entry));
}
