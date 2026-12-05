// Pure helpers for the data export (no database), so they can be unit tested.

/** Keeps only allowed keys, de-duplicated, in the allowed (app) order. */
export function pickModuleKeys(requested, allowedKeys) {
  if (!Array.isArray(requested)) return [];
  const wanted = new Set(requested.filter((k) => typeof k === "string"));
  return allowedKeys.filter((key) => wanted.has(key));
}

/** e.g. hain-data-2026-10-10.json (or .pdf) */
export function exportFileName(date = new Date(), extension = "json") {
  return `hain-data-${date.toISOString().slice(0, 10)}.${extension}`;
}

/** "ryan@gmail.com" → "r***@gmail.com", so the app can say where it went. */
export function maskEmail(email) {
  const [name, domain] = String(email || "").split("@");
  if (!name || !domain) return "";
  return `${name[0]}***@${domain}`;
}
