export const APPROVED_EMAIL_PROVIDERS = new Set([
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
]);

export const PASSWORD_POLICY = {
  minLength: 8,
  maxLength: 64,
};

const EMAIL_REGEX = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const PASSWORD_SPECIAL_REGEX = /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/;
const EMOJI_REGEX = /[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{FE00}-\u{FEFF}]/u;
const CONTROL_CHARS_REGEX = /[\u0000-\u001F\u007F]/g;
const STRICT_TEXT_REGEX = /^[A-Za-z0-9 .,'-]+$/;
const PROFILE_BIO_REGEX = /^[A-Za-z0-9 .,'!?\-()]+$/;
const ALLOWED_GENDERS = new Set(["male", "female", "prefer not to say"]);

export function normalizeEmail(email) {
  return String(email ?? "").trim().toLowerCase();
}

export function isValidEmail(email) {
  return EMAIL_REGEX.test(normalizeEmail(email));
}

export function getEmailDomain(email) {
  if (!isValidEmail(email)) return null;
  return normalizeEmail(email).split("@")[1] ?? null;
}

export function isApprovedEmailProvider(email) {
  const domain = getEmailDomain(email);
  return domain ? APPROVED_EMAIL_PROVIDERS.has(domain) : false;
}

export function sanitizeText(value) {
  return String(value ?? "").replace(CONTROL_CHARS_REGEX, "").trim();
}

export function sanitizeMultiSpaceText(value) {
  return sanitizeText(value);
}

function sanitizeOptionalText(value) {
  if (value == null) return undefined;
  return sanitizeText(value);
}

function sanitizeOptionalMultiSpaceText(value) {
  if (value == null) return undefined;
  return sanitizeMultiSpaceText(value);
}

export function containsEmoji(value) {
  return EMOJI_REGEX.test(String(value ?? ""));
}

export function isSafeStrictText(value) {
  return STRICT_TEXT_REGEX.test(String(value ?? ""));
}

export function isValidPassword(password) {
  const value = String(password ?? "");

  if (value.length < PASSWORD_POLICY.minLength || value.length > PASSWORD_POLICY.maxLength) return false;
  if (/\s/.test(value)) return false;
  if (!/[A-Z]/.test(value)) return false;
  if (!/[a-z]/.test(value)) return false;
  if (!/\d/.test(value)) return false;
  if (!PASSWORD_SPECIAL_REGEX.test(value)) return false;

  return true;
}

export function getPasswordValidationErrors(password) {
  const value = String(password ?? "");
  const errors = [];

  if (value.length < PASSWORD_POLICY.minLength || value.length > PASSWORD_POLICY.maxLength) {
    errors.push(`Password must be ${PASSWORD_POLICY.minLength}-${PASSWORD_POLICY.maxLength} characters long.`);
  }
  if (/\s/.test(value)) errors.push("Password must not contain spaces.");
  if (!/[A-Z]/.test(value)) errors.push("Password must include at least one uppercase letter.");
  if (!/[a-z]/.test(value)) errors.push("Password must include at least one lowercase letter.");
  if (!/\d/.test(value)) errors.push("Password must include at least one number.");
  if (!PASSWORD_SPECIAL_REGEX.test(value)) errors.push("Password must include at least one special character.");

  return errors;
}

export function sanitizeProfilePayload(payload = {}) {
  return {
    preferredLanguage: sanitizeOptionalText(payload.preferredLanguage),
    gender: sanitizeOptionalText(payload.gender),
    address: undefined,
    displayName: sanitizeOptionalMultiSpaceText(payload.displayName),
    bio: sanitizeOptionalMultiSpaceText(payload.bio),
    profileImageUrl: sanitizeOptionalText(payload.profileImageUrl),
    dateOfBirth: sanitizeOptionalText(payload.dateOfBirth),
    interests: Array.isArray(payload.interests)
      ? payload.interests.map((item) => sanitizeMultiSpaceText(item)).filter(Boolean)
      : undefined,
    dietaryRestrictions: Array.isArray(payload.dietaryRestrictions)
      ? payload.dietaryRestrictions.map((item) => sanitizeMultiSpaceText(item)).filter(Boolean)
      : undefined,
    foodPreferences: Array.isArray(payload.foodPreferences)
      ? payload.foodPreferences.map((item) => sanitizeMultiSpaceText(item)).filter(Boolean)
      : undefined,
    dislikedFoods: Array.isArray(payload.dislikedFoods)
      ? payload.dislikedFoods.map((item) => sanitizeMultiSpaceText(item)).filter(Boolean)
      : undefined,
    allergens: Array.isArray(payload.allergens)
      ? payload.allergens.map((item) => sanitizeMultiSpaceText(item)).filter(Boolean)
      : undefined,
  };
}

export function isValidDisplayName(value) {
  const sanitized = sanitizeMultiSpaceText(value);
  return sanitized.length > 0 && !containsEmoji(sanitized) && isSafeStrictText(sanitized);
}

export function isValidProfileBio(value) {
  const sanitized = sanitizeMultiSpaceText(value);
  return sanitized.length > 0 && !containsEmoji(sanitized) && PROFILE_BIO_REGEX.test(sanitized);
}

export function isAllowedGender(value) {
  const sanitized = sanitizeText(value).toLowerCase();
  return ALLOWED_GENDERS.has(sanitized);
}
