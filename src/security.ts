export const uuidRegex =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const normalizeString = (value: unknown) =>
  typeof value === "string" ? value.trim() : "";

export const isUuid = (value: unknown) =>
  typeof value === "string" && uuidRegex.test(value.trim());

export const getAllowedValue = <T extends string>(
  value: unknown,
  allowed: ReadonlySet<T>,
): T | null => {
  const normalized = normalizeString(value).toLowerCase() as T;
  return allowed.has(normalized) ? normalized : null;
};

export const getOptionalAllowedValue = <T extends string>(
  value: unknown,
  allowed: ReadonlySet<T>,
) => {
  const normalized = normalizeString(value).toLowerCase();
  if (!normalized) return "";
  return allowed.has(normalized as T) ? (normalized as T) : null;
};

export const parseBoundedInt = (
  value: unknown,
  fallback: number,
  min: number,
  max: number,
) => {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(parsed, min), max);
};

export const parseDateOnly = (value: unknown) => {
  const normalized = normalizeString(value);
  if (!normalized) return "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) return null;

  const date = new Date(`${normalized}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return null;

  const [year, month, day] = normalized.split("-").map(Number);
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() + 1 !== month ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  return normalized;
};

export const quoteIdentifier = (identifier: string) =>
  `"${identifier.replace(/"/g, '""')}"`;

