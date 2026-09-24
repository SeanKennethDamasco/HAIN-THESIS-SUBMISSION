/**
 * Birthdate / minimum-age helpers. HAIN accounts are 18+ only (see the
 * Terms of Service and Privacy Policy), checked at Create Account and again
 * during profile setup for accounts that signed up without a birthdate
 * (e.g. Google). The server enforces the same rule.
 */
export const MIN_ACCOUNT_AGE = 18;

export const AGE_LIMIT_MESSAGE = `You must be at least ${MIN_ACCOUNT_AGE} years old to create a HAIN account.`;

/** Full years between `birthdate` and `today`. */
export function getAge(birthdate: Date, today: Date = new Date()): number {
  let age = today.getFullYear() - birthdate.getFullYear();
  const hadBirthdayThisYear =
    today.getMonth() > birthdate.getMonth() ||
    (today.getMonth() === birthdate.getMonth() && today.getDate() >= birthdate.getDate());
  if (!hadBirthdayThisYear) age -= 1;
  return age;
}

export function isOldEnough(birthdate: Date): boolean {
  return getAge(birthdate) >= MIN_ACCOUNT_AGE;
}

/** Local-date YYYY-MM-DD (what the API stores), without any UTC shift. */
export function toISODate(date: Date): string {
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${mm}-${dd}`;
}

/** Parses the API's YYYY-MM-DD as a local date (not UTC midnight). */
export function parseISODate(value: string | null | undefined): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? "");
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(date.getTime()) ? null : date;
}

/** MM/DD/YYYY, matching the profile setup screen. */
export function formatBirthdate(date: Date): string {
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${mm}/${dd}/${date.getFullYear()}`;
}

/** Latest birthdate that is still old enough — a sensible picker maximum. */
export function latestAllowedBirthdate(today: Date = new Date()): Date {
  return new Date(today.getFullYear() - MIN_ACCOUNT_AGE, today.getMonth(), today.getDate());
}
