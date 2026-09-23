export const APPROVED_EMAIL_PROVIDERS = [
  "gmail.com",
  "yahoo.com",
  "ymail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "proton.me",
  "protonmail.com",
  "aol.com",
  "gmx.com",
] as const;

export const PASSWORD_POLICY = {
  minLength: 8,
  maxLength: 64,
  requiresUppercase: true,
  requiresLowercase: true,
  requiresNumber: true,
  requiresSpecial: true,
  disallowSpaces: true,
  disallowEmoji: true,
} as const;

const EMAIL_REGEX = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const PASSWORD_SPECIAL_REGEX = /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/;
const EMOJI_REGEX = /[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{FE00}-\u{FEFF}]/u;
const CONTROL_CHARS_REGEX = /[\u0000-\u001F\u007F]/g;
const STRICT_TEXT_REGEX = /^[A-Za-z0-9 .,'-]+$/;
const DISPLAY_NAME_ALLOWED_CHARS_REGEX = /[^A-Za-z0-9 .,'-]/g;
const FOOD_NAME_ALLOWED_CHARS_REGEX = /[^A-Za-z0-9 .,'&()-]/g;
const PROFILE_BIO_ALLOWED_CHARS_REGEX = /[^A-Za-z0-9 .,'!?\-()]/g;
const GENERAL_TEXT_ALLOWED_CHARS_REGEX = /[^A-Za-z0-9 .,'!?\-()]/g;
const DATE_INPUT_ALLOWED_CHARS_REGEX = /[^\d/]/g;
const GENDER_OPTIONS = ["Male", "Female", "Prefer not to say"] as const;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  return EMAIL_REGEX.test(normalizeEmail(email));
}

export function getEmailDomain(email: string): string | null {
  if (!isValidEmail(email)) return null;
  return normalizeEmail(email).split("@")[1] ?? null;
}

export function isApprovedEmailProvider(email: string): boolean {
  const domain = getEmailDomain(email);
  return domain ? APPROVED_EMAIL_PROVIDERS.includes(domain as (typeof APPROVED_EMAIL_PROVIDERS)[number]) : false;
}

export function sanitizeText(value: string): string {
  return value.replace(CONTROL_CHARS_REGEX, "").trim();
}

export function sanitizeMultiSpaceText(value: string): string {
  return sanitizeText(value);
}

export function sanitizeInputText(value: string): string {
  return value.replace(CONTROL_CHARS_REGEX, "").trimStart();
}

export function containsEmoji(value: string): boolean {
  return EMOJI_REGEX.test(value);
}

/** Strips emoji as the user types — used to keep emoji out of fields (like
 * passwords) that should never accept them in the first place. */
export function stripEmoji(value: string): string {
  return value.replace(new RegExp(EMOJI_REGEX, "gu"), "");
}

/** Strips emoji before handing text to TTS — some engines read them aloud. */
export function stripEmojiForSpeech(value: string): string {
  return value.replace(new RegExp(EMOJI_REGEX, "gu"), "").replace(/\s{2,}/g, " ").trim();
}

export function isSafeStrictText(value: string): boolean {
  return STRICT_TEXT_REGEX.test(value);
}

export function isValidPassword(password: string): boolean {
  if (password.length < PASSWORD_POLICY.minLength || password.length > PASSWORD_POLICY.maxLength) {
    return false;
  }

  if (PASSWORD_POLICY.disallowSpaces && /\s/.test(password)) return false;
  if (PASSWORD_POLICY.disallowEmoji && EMOJI_REGEX.test(password)) return false;
  if (PASSWORD_POLICY.requiresUppercase && !/[A-Z]/.test(password)) return false;
  if (PASSWORD_POLICY.requiresLowercase && !/[a-z]/.test(password)) return false;
  if (PASSWORD_POLICY.requiresNumber && !/\d/.test(password)) return false;
  if (PASSWORD_POLICY.requiresSpecial && !PASSWORD_SPECIAL_REGEX.test(password)) return false;

  return true;
}

export function getPasswordValidationErrors(password: string): string[] {
  const errors: string[] = [];

  if (password.length < PASSWORD_POLICY.minLength || password.length > PASSWORD_POLICY.maxLength) {
    errors.push(`Password must be ${PASSWORD_POLICY.minLength}-${PASSWORD_POLICY.maxLength} characters long.`);
  }
  if (PASSWORD_POLICY.disallowSpaces && /\s/.test(password)) {
    errors.push("Password must not contain spaces.");
  }
  if (PASSWORD_POLICY.disallowEmoji && EMOJI_REGEX.test(password)) {
    errors.push("Password must not contain emojis.");
  }
  if (PASSWORD_POLICY.requiresUppercase && !/[A-Z]/.test(password)) {
    errors.push("Password must include at least one uppercase letter.");
  }
  if (PASSWORD_POLICY.requiresLowercase && !/[a-z]/.test(password)) {
    errors.push("Password must include at least one lowercase letter.");
  }
  if (PASSWORD_POLICY.requiresNumber && !/\d/.test(password)) {
    errors.push("Password must include at least one number.");
  }
  if (PASSWORD_POLICY.requiresSpecial && !PASSWORD_SPECIAL_REGEX.test(password)) {
    errors.push("Password must include at least one special character.");
  }

  return errors;
}

export function getPasswordStrength(password: string): "weak" | "medium" | "strong" {
  if (password.length < PASSWORD_POLICY.minLength) return "weak";

  let score = 0;
  if (/[a-z]/.test(password)) score++;
  if (/[A-Z]/.test(password)) score++;
  if (/\d/.test(password)) score++;
  if (PASSWORD_SPECIAL_REGEX.test(password)) score++;
  if (!/\s/.test(password)) score++;
  if (password.length >= 12) score++;

  if (score <= 3) return "weak";
  if (score <= 5) return "medium";
  return "strong";
}

export function isValidDisplayName(value: string): boolean {
  const sanitized = sanitizeMultiSpaceText(value);
  return sanitized.length > 0 && !containsEmoji(sanitized) && isSafeStrictText(sanitized);
}

export function sanitizeDisplayNameInput(value: string): string {
  return sanitizeInputText(value).replace(DISPLAY_NAME_ALLOWED_CHARS_REGEX, "");
}

export function sanitizeProfileBioInput(value: string): string {
  return sanitizeInputText(value).replace(PROFILE_BIO_ALLOWED_CHARS_REGEX, "");
}

/** For free-text food/allergen/ingredient names (search boxes, "Other" fields). */
export function sanitizeFoodNameInput(value: string): string {
  return sanitizeInputText(value).replace(FOOD_NAME_ALLOWED_CHARS_REGEX, "");
}

export function sanitizeDateInput(value: string): string {
  return sanitizeText(value).replace(DATE_INPUT_ALLOWED_CHARS_REGEX, "").slice(0, 10);
}

export function getDisplayNameValidationError(value: string): string | null {
  const sanitized = sanitizeMultiSpaceText(value);

  if (!sanitized) {
    return "Display name is required.";
  }
  if (containsEmoji(sanitized)) {
    return "Emojis are not accepted in the display name.";
  }
  if (!isSafeStrictText(sanitized)) {
    return "Display name contains unsupported characters.";
  }

  return null;
}

export function isAllowedGender(value: string): boolean {
  if (!value) return false;
  return GENDER_OPTIONS.some((option) => option.toLowerCase() === value.toLowerCase());
}

export { GENDER_OPTIONS };
