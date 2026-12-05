// Stats endpoints can fail, return null fields, or send numeric strings from
// Postgres COUNT(). These helpers keep dashboard cards rendering either way.

/** A finite number, or `fallback` when the value is missing or not numeric. */
export const toCount = (value: unknown, fallback = 0): number => {
  const parsed = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof parsed === "number" && Number.isFinite(parsed) ? parsed : fallback;
};

/** A finite number, or null when the value is missing or not numeric. */
export const toCountOrNull = (value: unknown): number | null => {
  const parsed = toCount(value, Number.NaN);
  return Number.isNaN(parsed) ? null : parsed;
};

/** Locale-formatted count, or "N/A" when the value is missing or not numeric. */
export const formatCount = (value: unknown): string => {
  const parsed = toCountOrNull(value);
  return parsed === null ? "N/A" : parsed.toLocaleString();
};

/** The response body as a plain object, or an empty object for anything else. */
export const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
