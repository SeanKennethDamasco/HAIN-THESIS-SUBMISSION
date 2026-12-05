/**
 * Spelling-tolerant matching for on-phone search boxes (pantry, grocery,
 * saved recipes, Browse). Same rules as the server's utils/foodSearch.js, so
 * "letson" finds "Lechon", "pansit" finds "Pancit Canton", "kare kare" finds
 * "Kare-Kare". Keep the two in step.
 */
export function foodSearchKey(value: string | null | undefined): string {
  return String(value ?? "")
    .toLowerCase()
    .replace(/ñ/g, "ny")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ch/g, "ts")
    .replace(/qu/g, "k")
    .replace(/c([eiy])/g, "s$1")
    .replace(/c/g, "k")
    .replace(/ph/g, "f")
    .replace(/f/g, "p")
    .replace(/z/g, "s")
    .replace(/ll/g, "ly")
    .replace(/e/g, "i")
    .replace(/o/g, "u")
    .replace(/[^a-z0-9]+/g, "")
    .replace(/(.)\1+/g, "$1");
}

/** True when `text` contains `query`, as typed or by food spelling key. */
export function matchesFoodSearch(text: string | null | undefined, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const haystack = String(text ?? "").toLowerCase();
  if (haystack.includes(q)) return true;
  const key = foodSearchKey(q);
  return key.length >= 3 && foodSearchKey(haystack).includes(key);
}
