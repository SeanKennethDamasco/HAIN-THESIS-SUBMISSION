import bcrypt from "bcryptjs";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import dotenv from "dotenv";
import { OAuth2Client } from "google-auth-library";
import pool, { query, resetDailyActiveTracking } from "../../db.js";
import { NotificationType, createNotification, formatPhilippineTimestamp } from "../services/notificationService.js";
import {
  getUserTier,
  getLimits as getSubscriptionLimits,
  getWeeklyUsageCount,
  getDailyUsageCount,
  getDistinctUsageCount,
} from "../utils/subscriptionLimits.js";
import {
  getPasswordValidationErrors,
  isAllowedGender,
  isValidDisplayName,
  isValidEmail,
  isValidPassword,
  isValidProfileBio,
  normalizeEmail,
  sanitizeProfilePayload,
  sanitizeText,
  getBirthdateValidationError,
} from "../utils/validation.js";
import { generateVerificationCode, hashVerificationCode } from "../utils/emailVerification.js";
import { getFoodWords, validateFoodList } from "../utils/foodNames.js";
import { sendPasswordResetEmail, sendVerificationEmail } from "../services/emailService.js";

dotenv.config();

const JWT_SECRET = process.env.JWT_SECRET;
const ACCESS_TOKEN_EXPIRES_IN = process.env.ACCESS_TOKEN_EXPIRES_IN || "15m";
// Sliding: every refresh pushes the expiry out again, so a session only ends
// on logout, a password reset, or a full year without opening the app.
const REFRESH_TOKEN_EXPIRES_IN_DAYS = Number(process.env.REFRESH_TOKEN_EXPIRES_IN_DAYS || 365);
const MAX_ACTIVE_REFRESH_TOKENS_PER_USER = Number(process.env.MAX_ACTIVE_REFRESH_TOKENS_PER_USER || 50);
const VERIFICATION_CODE_EXPIRES_IN_MINUTES = 15;
const GOOGLE_WEB_CLIENT_ID = process.env.GOOGLE_WEB_CLIENT_ID;
const rateLimitStore = new Map();
const cooldownStore = new Map();
const googleOAuthClient = new OAuth2Client();

// ─── HELPERS ─────────────────────────────────────────────────────────────────

// Ensure last_login_at column exists (safe to run every startup)
(async () => {
  try {
    await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ`);
    await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS is_verified BOOLEAN DEFAULT FALSE`);
    await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ`);
    await query(`ALTER TABLE refresh_tokens ADD COLUMN IF NOT EXISTS last_used_at TIMESTAMPTZ`);
    await query(`
      CREATE TABLE IF NOT EXISTS email_verification_codes (
        id BIGSERIAL PRIMARY KEY,
        user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
        code_hash TEXT NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL,
        consumed_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await query(`
      CREATE INDEX IF NOT EXISTS idx_email_verification_codes_user_created
      ON email_verification_codes (user_id, created_at DESC)
    `);
    await query(`
      CREATE TABLE IF NOT EXISTS password_reset_codes (
        id BIGSERIAL PRIMARY KEY,
        user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
        code_hash TEXT NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL,
        consumed_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await query(`
      CREATE INDEX IF NOT EXISTS idx_password_reset_codes_user_created
      ON password_reset_codes (user_id, created_at DESC)
    `);
    await query(`
      CREATE TABLE IF NOT EXISTS refresh_tokens (
        id BIGSERIAL PRIMARY KEY,
        user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL,
        revoked_at TIMESTAMPTZ,
        last_used_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await query(`
      CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user_created
      ON refresh_tokens (user_id, created_at DESC)
    `);
    await query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_refresh_tokens_token_hash
      ON refresh_tokens (token_hash)
    `);
  } catch (err) {
    // Non-fatal — column may already exist or table not ready yet
  }
})();

// Backfill additional auth columns independently so one missing column does not block the rest.
(async () => {
  const run = async (sql) => {
    try {
      await query(sql);
    } catch (error) {
      console.error("Auth migration error:", error.message);
    }
  };

  await run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE`);
  await run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ`);
  await run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS deletion_requested_at TIMESTAMPTZ`);
  
  // Account status for banning/suspension
  await run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS account_status TEXT DEFAULT 'active'`);
  await run(`ALTER TABLE users ADD CONSTRAINT chk_users_account_status CHECK (account_status IN ('active', 'banned', 'suspended'))`);
  await run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS banned_at TIMESTAMPTZ`);
  await run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS suspended_at TIMESTAMPTZ`);
  await run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS ban_reason TEXT`);
  await run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS suspension_reason TEXT`);
  await run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ`);
  await run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ`);
  await run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS date_of_birth DATE`);
  await run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_completed BOOLEAN DEFAULT FALSE`);
  await run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS preferred_language TEXT`);
  await run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS gender TEXT`);
  await run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS address TEXT`);
  await run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS interests JSONB DEFAULT '[]'::jsonb`);
  await run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS dietary_restrictions JSONB DEFAULT '[]'::jsonb`);
  await run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS food_preferences JSONB DEFAULT '[]'::jsonb`);
  await run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS subscription_tier TEXT DEFAULT 'free'`);
  // Drop old constraint (may only allow free/premium/pro) and recreate with basic included
  await run(`ALTER TABLE users DROP CONSTRAINT IF EXISTS chk_users_subscription`);
  await run(`ALTER TABLE users ADD CONSTRAINT chk_users_subscription CHECK (subscription_tier IN ('free','freemium','basic','premium','pro'))`);
  // Migrate any 'freemium' stored values to 'free'
  await run(`UPDATE users SET subscription_tier = 'free' WHERE subscription_tier = 'freemium'`);
  await run(`ALTER TABLE users ALTER COLUMN username DROP NOT NULL`);
  await run(`ALTER TABLE users ALTER COLUMN first_name DROP NOT NULL`);
  await run(`ALTER TABLE users ALTER COLUMN last_name DROP NOT NULL`);
  await run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS google_id TEXT`);
  await run(`CREATE UNIQUE INDEX IF NOT EXISTS uq_users_google_id ON users (google_id) WHERE google_id IS NOT NULL`);
  await run(`
    CREATE TABLE IF NOT EXISTS pending_signups (
      email TEXT PRIMARY KEY,
      password_hash TEXT NOT NULL,
      date_of_birth DATE,
      code_hash TEXT NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
})();

function getClientIp(req) {
  const forwardedFor = req.headers["x-forwarded-for"];
  if (typeof forwardedFor === "string" && forwardedFor.length > 0) {
    return forwardedFor.split(",")[0].trim();
  }

  return req.ip || req.socket?.remoteAddress || "unknown";
}

function normalizeLimiterKeyPart(value) {
  if (value == null) {
    return "unknown";
  }

  return String(value).trim().toLowerCase() || "unknown";
}

function pruneStore(store) {
  const now = Date.now();

  for (const [key, entry] of store.entries()) {
    const expiresAt = entry?.resetAt ?? entry?.expiresAt ?? 0;
    if (expiresAt <= now) {
      store.delete(key);
    }
  }
}

function createRateLimiter({
  keyPrefix,
  windowMs,
  maxRequests,
  message,
  keyGenerator,
}) {
  return (req, res, next) => {
    pruneStore(rateLimitStore);

    const key = `${keyPrefix}:${keyGenerator(req)}`;
    const now = Date.now();
    const existing = rateLimitStore.get(key);

    if (!existing || existing.resetAt <= now) {
      rateLimitStore.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }

    if (existing.count >= maxRequests) {
      const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.set("Retry-After", String(retryAfterSeconds));
      return res.status(429).json({ error: message });
    }

    existing.count += 1;
    rateLimitStore.set(key, existing);
    return next();
  };
}

function createCooldown({
  keyPrefix,
  cooldownMs,
  message,
  keyGenerator,
}) {
  return (req, res, next) => {
    pruneStore(cooldownStore);

    const key = `${keyPrefix}:${keyGenerator(req)}`;
    const now = Date.now();
    const existing = cooldownStore.get(key);

    if (existing && existing.expiresAt > now) {
      const retryAfterSeconds = Math.max(1, Math.ceil((existing.expiresAt - now) / 1000));
      res.set("Retry-After", String(retryAfterSeconds));
      return res.status(429).json({ error: message });
    }

    cooldownStore.set(key, { expiresAt: now + cooldownMs });
    return next();
  };
}

function getNormalizedEmailFromRequest(req) {
  return normalizeLimiterKeyPart(normalizeEmail(req.body?.email));
}

export const signupRateLimitByIp = createRateLimiter({
  keyPrefix: "signup-ip",
  windowMs: 15 * 60 * 1000,
  maxRequests: 5,
  message: "Too many signup attempts. Please try again later.",
  keyGenerator: (req) => normalizeLimiterKeyPart(getClientIp(req)),
});

export const loginRateLimitByIp = createRateLimiter({
  keyPrefix: "login-ip",
  windowMs: 15 * 60 * 1000,
  maxRequests: 10,
  message: "Too many login attempts. Please try again later.",
  keyGenerator: (req) => normalizeLimiterKeyPart(getClientIp(req)),
});

export const loginRateLimitByEmail = createRateLimiter({
  keyPrefix: "login-email",
  windowMs: 15 * 60 * 1000,
  maxRequests: 8,
  message: "Too many login attempts for this account. Please try again later.",
  keyGenerator: getNormalizedEmailFromRequest,
});

export const forgotPasswordRateLimitByIp = createRateLimiter({
  keyPrefix: "forgot-ip",
  windowMs: 15 * 60 * 1000,
  maxRequests: 5,
  message: "Too many password reset requests. Please try again later.",
  keyGenerator: (req) => normalizeLimiterKeyPart(getClientIp(req)),
});

export const forgotPasswordCooldownByEmail = createCooldown({
  keyPrefix: "forgot-email",
  cooldownMs: 60 * 1000,
  message: "Please wait before requesting another password reset code.",
  keyGenerator: getNormalizedEmailFromRequest,
});

export const resendVerificationRateLimitByUser = createRateLimiter({
  keyPrefix: "resend-user",
  windowMs: 15 * 60 * 1000,
  maxRequests: 5,
  message: "Too many verification code requests. Please try again later.",
  keyGenerator: (req) => normalizeLimiterKeyPart(req.user?.user_id),
});

export const resendVerificationCooldownByUser = createCooldown({
  keyPrefix: "resend-user",
  cooldownMs: 60 * 1000,
  message: "Please wait before requesting another verification code.",
  keyGenerator: (req) => normalizeLimiterKeyPart(req.user?.user_id),
});

export const verifyEmailRateLimitByUser = createRateLimiter({
  keyPrefix: "verify-user",
  windowMs: 15 * 60 * 1000,
  maxRequests: 10,
  message: "Too many verification attempts. Please try again later.",
  keyGenerator: (req) => normalizeLimiterKeyPart(req.user?.user_id),
});

export const resetPasswordRateLimitByIp = createRateLimiter({
  keyPrefix: "reset-ip",
  windowMs: 15 * 60 * 1000,
  maxRequests: 10,
  message: "Too many password reset attempts. Please try again later.",
  keyGenerator: (req) => normalizeLimiterKeyPart(getClientIp(req)),
});

export const refreshRateLimitByIp = createRateLimiter({
  keyPrefix: "refresh-ip",
  windowMs: 5 * 60 * 1000,
  maxRequests: 30,
  message: "Too many session refresh attempts. Please try again later.",
  keyGenerator: (req) => normalizeLimiterKeyPart(getClientIp(req)),
});

function signAccessToken(user) {
  return jwt.sign(
    { user_id: user.user_id, email: user.email, token_type: "access" },
    JWT_SECRET,
    { expiresIn: ACCESS_TOKEN_EXPIRES_IN },
  );
}

function generateRefreshToken() {
  return crypto.randomBytes(48).toString("hex");
}

function signPendingSignupToken(email) {
  return jwt.sign(
    { email, token_type: "pending_signup" },
    JWT_SECRET,
    { expiresIn: `${VERIFICATION_CODE_EXPIRES_IN_MINUTES}m` },
  );
}

function verifyPendingSignupToken(token) {
  return jwt.verify(token, JWT_SECRET);
}

export function hashRefreshToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

async function issueRefreshToken(userId, db = { query }) {
  const refreshToken = generateRefreshToken();

  await db.query(
    `INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
     VALUES ($1, $2, NOW() + ($3 * INTERVAL '1 day'))`,
    [userId, hashRefreshToken(refreshToken), REFRESH_TOKEN_EXPIRES_IN_DAYS],
  );

  await db.query(
    `DELETE FROM refresh_tokens
     WHERE user_id = $1
       AND id NOT IN (
         SELECT id
         FROM refresh_tokens
         WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > NOW()
         ORDER BY created_at DESC
         LIMIT $2
       )`,
    [userId, MAX_ACTIVE_REFRESH_TOKENS_PER_USER],
  );

  await db.query(
    `DELETE FROM refresh_tokens
     WHERE user_id = $1
       AND (revoked_at IS NOT NULL OR expires_at <= NOW())`,
    [userId],
  );

  return refreshToken;
}

async function issueSessionTokens(user, db = { query }) {
  const accessToken = signAccessToken(user);
  const refreshToken = await issueRefreshToken(user.user_id, db);
  return { accessToken, refreshToken };
}

async function issueVerificationCode(userId, email, db = { query }) {
  const code = generateVerificationCode();
  const codeHash = hashVerificationCode(code);
  const expiresAt = new Date(Date.now() + VERIFICATION_CODE_EXPIRES_IN_MINUTES * 60 * 1000);

  await db.query(
    `UPDATE email_verification_codes
     SET consumed_at = NOW()
     WHERE user_id = $1 AND consumed_at IS NULL`,
    [userId],
  );

  await db.query(
    `INSERT INTO email_verification_codes (user_id, code_hash, expires_at)
     VALUES ($1, $2, $3)`,
    [userId, codeHash, expiresAt],
  );

  const deliveryResult = await sendVerificationEmail(email, code);
  return {
    ...deliveryResult,
    expiresAt: expiresAt.toISOString(),
  };
}

async function issuePasswordResetCode(userId, email, db = { query }) {
  const code = generateVerificationCode();
  const codeHash = hashVerificationCode(code);
  const expiresAt = new Date(Date.now() + VERIFICATION_CODE_EXPIRES_IN_MINUTES * 60 * 1000);

  await db.query(
    `UPDATE password_reset_codes
     SET consumed_at = NOW()
     WHERE user_id = $1 AND consumed_at IS NULL`,
    [userId],
  );

  await db.query(
    `INSERT INTO password_reset_codes (user_id, code_hash, expires_at)
     VALUES ($1, $2, $3)`,
    [userId, codeHash, expiresAt],
  );

  const deliveryResult = await sendPasswordResetEmail(email, code);
  return {
    ...deliveryResult,
    expiresAt: expiresAt.toISOString(),
  };
}

async function removeUnverifiedUserByEmail(email, db = { query }) {
  const existing = await db.query(
    `SELECT user_id, is_verified
     FROM users
     WHERE email = $1
     LIMIT 1`,
    [email],
  );

  if (existing.rowCount === 0) {
    return { removed: false, verified: false };
  }

  const user = existing.rows[0];
  if (user.is_verified) {
    return { removed: false, verified: true };
  }

  await db.query(`DELETE FROM users WHERE user_id = $1`, [user.user_id]);
  return { removed: true, verified: false };
}

function mapAuthUser(row) {
  if (!row) {
    return row;
  }

  const { allergen_profile, ...rest } = row;

  return {
    ...rest,
    username: row.username ?? row.email?.split("@")[0] ?? null,
    disliked_foods: row.disliked_foods ?? [],
    allergens: allergen_profile ?? row.allergens ?? [],
  };
}

function handleKnownAuthError(res, err) {
  const constraint = err?.constraint;
  const code = err?.code;

  if (constraint === "chk_users_email") {
    return res.status(400).json({ error: "Enter a valid email address without unsupported characters." });
  }

  if (constraint === "chk_users_age") {
    return res.status(400).json({ error: "You must be at least 18 years old to create an account." });
  }

  if (constraint === "users_email_key") {
    return res.status(409).json({ error: "Email is already registered." });
  }

  if (constraint === "users_username_key") {
    return res.status(409).json({ error: "Generated username already exists. Please try again." });
  }

  if (code === "22007") {
    return res.status(400).json({ error: "Enter a valid date of birth." });
  }

  return null;
}

// ─── AUTH ROUTE HANDLERS ──────────────────────────────────────────────────────

/**
 * POST /auth/signup
 */
export async function signup(req, res) {
  const client = await pool.connect();
  try {
    const email = normalizeEmail(req.body.email);
    const password = String(req.body.password ?? "");
    const rawDateOfBirth = sanitizeText(req.body.dateOfBirth);
    const dateOfBirth = rawDateOfBirth || null;

    if (!email || !password) {
      return res.status(400).json({ error: "Email and password are required." });
    }
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: "Enter a valid email address." });
    }
    if (!isValidPassword(password)) {
      return res.status(400).json({ error: getPasswordValidationErrors(password)[0] });
    }
    // Age gate at the earliest point — HAIN is 18+ only.
    if (!dateOfBirth) {
      return res.status(400).json({ error: "Date of birth is required." });
    }
    const birthdateError = getBirthdateValidationError(dateOfBirth);
    if (birthdateError) {
      return res.status(400).json({ error: birthdateError });
    }

    await client.query("BEGIN");

    const existingAccount = await removeUnverifiedUserByEmail(email, client);
    if (existingAccount.verified) {
      await client.query("ROLLBACK");
      return res.status(409).json({ error: "Email is already registered." });
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);
    const verificationCode = generateVerificationCode();
    const verificationCodeHash = hashVerificationCode(verificationCode);
    const verificationExpiresAt = new Date(Date.now() + VERIFICATION_CODE_EXPIRES_IN_MINUTES * 60 * 1000);

    await client.query(
      `INSERT INTO pending_signups (email, password_hash, date_of_birth, code_hash, expires_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, NOW())
       ON CONFLICT (email)
       DO UPDATE SET
         password_hash = EXCLUDED.password_hash,
         date_of_birth = EXCLUDED.date_of_birth,
         code_hash = EXCLUDED.code_hash,
         expires_at = EXCLUDED.expires_at,
         updated_at = NOW()`,
      [email, passwordHash, dateOfBirth, verificationCodeHash, verificationExpiresAt],
    );

    const verificationResult = await sendVerificationEmail(email, verificationCode);
    if (!verificationResult?.delivered) {
      await client.query("ROLLBACK");
      return res.status(503).json({ error: "Email service is unavailable right now. Please try again later." });
    }

    await client.query("COMMIT");

    return res.status(201).json({
      message: "Verification code sent to your email.",
      verificationExpiresAt: verificationExpiresAt.toISOString(),
      pendingSignupToken: signPendingSignupToken(email),
      email,
    });
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch (_) {
      // Ignore rollback errors after an aborted transaction.
    }
    console.error("Signup error:", err);
    const handled = handleKnownAuthError(res, err);
    if (handled) return handled;
    return res.status(500).json({ error: "Internal server error." });
  } finally {
    client.release();
  }
}

export async function verifySignupEmail(req, res) {
  const client = await pool.connect();
  try {
    const code = sanitizeText(req.body.code);
    const pendingSignupToken = sanitizeText(req.body.pendingSignupToken);

    if (!pendingSignupToken) {
      return res.status(400).json({ error: "Pending signup session is required." });
    }
    if (!/^\d{6}$/.test(code)) {
      return res.status(400).json({ error: "Enter the 6-digit verification code." });
    }

    let payload;
    try {
      payload = verifyPendingSignupToken(pendingSignupToken);
    } catch {
      return res.status(401).json({ error: "Verification session expired. Sign up again to get a new code." });
    }

    const email = normalizeEmail(payload?.email);
    if (!email) {
      return res.status(401).json({ error: "Invalid verification session. Sign up again." });
    }

    await client.query("BEGIN");

    const pendingResult = await client.query(
      `SELECT email, password_hash, date_of_birth, code_hash, expires_at
       FROM pending_signups
       WHERE email = $1
       FOR UPDATE`,
      [email],
    );

    if (pendingResult.rowCount === 0) {
      await client.query("ROLLBACK");
      return res.status(400).json({ error: "No pending signup found. Sign up again to request a new code." });
    }

    const pending = pendingResult.rows[0];
    if (new Date(pending.expires_at).getTime() < Date.now()) {
      await client.query("ROLLBACK");
      return res.status(400).json({ error: "Verification code has expired. Request a new code." });
    }

    if (pending.code_hash !== hashVerificationCode(code)) {
      await client.query("ROLLBACK");
      return res.status(400).json({ error: "Incorrect verification code." });
    }

    const existingAccount = await removeUnverifiedUserByEmail(email, client);
    if (existingAccount.verified) {
      await client.query("ROLLBACK");
      return res.status(409).json({ error: "Email is already registered." });
    }

    const result = await client.query(
      `INSERT INTO users (email, password_hash, date_of_birth, subscription_tier, is_verified, email_verified_at)
       VALUES ($1, $2, $3, 'free', TRUE, NOW())
       RETURNING user_id, email, username, first_name, last_name, subscription_tier, profile_completed, created_at, is_verified, email_verified_at, TO_CHAR(date_of_birth, 'YYYY-MM-DD') AS date_of_birth;`,
      [email, pending.password_hash, pending.date_of_birth],
    );

    const user = mapAuthUser(result.rows[0]);
    const { accessToken, refreshToken } = await issueSessionTokens(user, client);
    await client.query(`DELETE FROM pending_signups WHERE email = $1`, [email]);
    await client.query("COMMIT");

    return res.json({
      accessToken,
      refreshToken,
      user,
      message: "Email verified successfully.",
    });
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch (_) {
      // Ignore rollback errors after an aborted transaction.
    }
    console.error("Verify signup email error:", err);
    const handled = handleKnownAuthError(res, err);
    if (handled) return handled;
    return res.status(500).json({ error: "Internal server error." });
  } finally {
    client.release();
  }
}

export async function resendSignupVerification(req, res) {
  const client = await pool.connect();
  try {
    const pendingSignupToken = sanitizeText(req.body.pendingSignupToken);
    if (!pendingSignupToken) {
      return res.status(400).json({ error: "Pending signup session is required." });
    }

    let payload;
    try {
      payload = verifyPendingSignupToken(pendingSignupToken);
    } catch {
      return res.status(401).json({ error: "Verification session expired. Sign up again to get a new code." });
    }

    const email = normalizeEmail(payload?.email);
    if (!email) {
      return res.status(401).json({ error: "Invalid verification session. Sign up again." });
    }

    await client.query("BEGIN");

    const pendingResult = await client.query(
      `SELECT email
       FROM pending_signups
       WHERE email = $1
       FOR UPDATE`,
      [email],
    );

    if (pendingResult.rowCount === 0) {
      await client.query("ROLLBACK");
      return res.status(400).json({ error: "No pending signup found. Sign up again to request a new code." });
    }

    const verificationCode = generateVerificationCode();
    const verificationCodeHash = hashVerificationCode(verificationCode);
    const verificationExpiresAt = new Date(Date.now() + VERIFICATION_CODE_EXPIRES_IN_MINUTES * 60 * 1000);

    await client.query(
      `UPDATE pending_signups
       SET code_hash = $2,
           expires_at = $3,
           updated_at = NOW()
       WHERE email = $1`,
      [email, verificationCodeHash, verificationExpiresAt],
    );

    const verificationResult = await sendVerificationEmail(email, verificationCode);
    if (!verificationResult?.delivered) {
      await client.query("ROLLBACK");
      return res.status(503).json({ error: "Email service is unavailable right now. Please try again later." });
    }

    await client.query("COMMIT");
    return res.json({
      message: "Verification code sent to your email.",
      verificationExpiresAt: verificationExpiresAt.toISOString(),
      pendingSignupToken: signPendingSignupToken(email),
      email,
    });
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch (_) {
      // Ignore rollback errors after an aborted transaction.
    }
    console.error("Resend signup verification error:", err);
    return res.status(500).json({ error: "Internal server error." });
  } finally {
    client.release();
  }
}

/**
 * POST /auth/login
 */
export async function login(req, res) {
  try {
    const email = normalizeEmail(req.body.email);
    const password = String(req.body.password ?? "");
    if (!email || !password) {
      return res.status(400).json({ error: "Email and password are required." });
    }
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: "Enter a valid email address." });
    }
    const result = await query(
      `SELECT user_id, email, password_hash, username, first_name, last_name, display_name,
              preferred_language, gender, address, interests, dietary_restrictions,
              disliked_foods, allergen_profile, subscription_tier, is_active,
              bio, profile_image_url, cover_image_url, profile_completed, deletion_requested_at, created_at,
              is_verified, email_verified_at, TO_CHAR(date_of_birth, 'YYYY-MM-DD') AS date_of_birth,
              account_status, banned_at, suspended_at, ban_reason
       FROM users WHERE email = $1 AND deleted_at IS NULL LIMIT 1;`,
      [email]
    );

    if (result.rowCount === 0) return res.status(401).json({ error: "Invalid credentials." });

    const user = result.rows[0];
    
    // Check account status - banned/suspended users cannot login
    if (user.account_status === "banned") {
      return res.status(403).json({
        error: "Account is banned.",
        bannedAt: user.banned_at,
        reason: user.ban_reason,
      });
    }
    
    if (user.account_status === "suspended") {
      return res.status(403).json({
        error: "Account is suspended.",
        suspendedAt: user.suspended_at,
        reason: user.suspension_reason,
      });
    }
    
    if (user.is_active === false) return res.status(403).json({ error: "Account is deactivated." });

    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) return res.status(401).json({ error: "Invalid credentials." });

    // Update last_login_at (non-fatal if column missing)
    try {
      await query("UPDATE users SET last_login_at = now() WHERE user_id = $1", [user.user_id]);
    } catch (_) {
      // Ignore — login should not fail because of this
    }

    // Logging back in during the 30-day deletion grace period reactivates the
    // account (data — pantry, grocery, posts — was never actually removed
    // yet). Make that explicit instead of silently leaving the account in a
    // pending-deletion state the user doesn't know about.
    let accountReactivated = false;
    if (user.deletion_requested_at) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query(
          "UPDATE users SET deletion_requested_at = NULL WHERE user_id = $1",
          [user.user_id]
        );
        await client.query(
          `UPDATE account_deletions
           SET status = 'cancelled', completed_at = timezone('Asia/Manila', now())
           WHERE user_id = $1 AND status = 'pending'`,
          [user.user_id]
        );
        await client.query("COMMIT");
        accountReactivated = true;
        user.deletion_requested_at = null;
        createNotification({
          userId: user.user_id,
          type: NotificationType.DELETION_UPDATE,
          title: "Account Reactivated",
          message: `Welcome back! You logged in before your scheduled deletion, so your account deletion request has been cancelled. Reactivated at ${formatPhilippineTimestamp(new Date())}.`,
          data: { status: "cancelled", cancelled_at: formatPhilippineTimestamp(new Date()) },
        }).catch((err) => console.error("Reactivation notification error:", err));
      } catch (err) {
        await client.query("ROLLBACK");
        console.error("Login reactivation error:", err);
      } finally {
        client.release();
      }
    }

    delete user.password_hash;

    if (!user.is_verified) {
      const verificationResult = await issueVerificationCode(user.user_id, user.email);
      if (!verificationResult?.delivered) {
        return res.status(503).json({ error: "Email service is unavailable right now. Please try again later." });
      }

      const normalizedUser = mapAuthUser(user);
      const { accessToken, refreshToken } = await issueSessionTokens(normalizedUser);
      return res.json({
        accessToken,
        refreshToken,
        user: normalizedUser,
        message: "Verification code sent to your email.",
        verificationExpiresAt: verificationResult.expiresAt,
        accountReactivated,
      });
    }

    const normalizedUser = mapAuthUser(user);
    const { accessToken, refreshToken } = await issueSessionTokens(normalizedUser);

    return res.json({
      accessToken,
      refreshToken,
      user: normalizedUser,
      accountReactivated,
    });
  } catch (err) {
    console.error("Login error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
}

/**
 * Verifies a Google ID token and returns its identity claims. Shared by
 * googleSignIn and checkGoogleAccount so both agree on what "valid" means.
 * Throws a { status, error } shaped object on failure.
 */
async function verifyGoogleIdToken(idToken) {
  if (!idToken) {
    throw { status: 400, error: "idToken is required." };
  }
  if (!GOOGLE_WEB_CLIENT_ID) {
    throw { status: 500, error: "Google sign-in is not configured yet." };
  }

  let payload;
  try {
    const ticket = await googleOAuthClient.verifyIdToken({
      idToken,
      audience: GOOGLE_WEB_CLIENT_ID,
    });
    payload = ticket.getPayload();
  } catch (err) {
    throw { status: 401, error: "Invalid Google sign-in token." };
  }

  if (!payload?.email || !payload?.sub) {
    throw { status: 401, error: "Invalid Google sign-in token." };
  }

  return { googleId: payload.sub, email: normalizeEmail(payload.email) };
}

/**
 * POST /auth/google/check
 * Verifies a Google ID token and reports whether it's already linked to a
 * HAIN account — without creating a session or a new account either way.
 * Lets the Sign Up screen tell "already registered" apart from "new account"
 * up front, so it never has to log a user in and then immediately back out.
 */
export async function checkGoogleAccount(req, res) {
  try {
    const { googleId, email } = await verifyGoogleIdToken(req.body.idToken);

    const result = await query(
      `SELECT 1 FROM users
       WHERE deleted_at IS NULL AND (google_id = $1 OR email = $2)
       LIMIT 1;`,
      [googleId, email],
    );

    return res.json({ exists: result.rowCount > 0 });
  } catch (err) {
    if (err?.status) return res.status(err.status).json({ error: err.error });
    console.error("Check Google account error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
}

/**
 * POST /auth/google
 * Verifies a Google ID token from the mobile client, then finds-or-links-or-
 * creates a user and issues the exact same session shape as /auth/login.
 * Google has already proven email ownership, so unlike password signup this
 * is a single step — no pending_signups / verification-code detour.
 */
export async function googleSignIn(req, res) {
  try {
    const { googleId, email } = await verifyGoogleIdToken(req.body.idToken);

    const AUTH_USER_COLUMNS = `user_id, email, username, first_name, last_name, display_name,
              preferred_language, gender, address, interests, dietary_restrictions,
              disliked_foods, allergen_profile, subscription_tier, is_active,
              bio, profile_image_url, cover_image_url, profile_completed, deletion_requested_at, created_at,
              is_verified, email_verified_at, TO_CHAR(date_of_birth, 'YYYY-MM-DD') AS date_of_birth`;

    let result = await query(
      `SELECT ${AUTH_USER_COLUMNS}
       FROM users WHERE google_id = $1 AND deleted_at IS NULL LIMIT 1;`,
      [googleId],
    );

    let user = result.rows[0];
    let isNewUser = false;

    if (!user) {
      // No account linked to this Google identity yet — check for an
      // existing password-based account with the same (Google-verified) email
      // and link it instead of creating a duplicate.
      result = await query(
        `SELECT ${AUTH_USER_COLUMNS}
         FROM users WHERE email = $1 AND deleted_at IS NULL LIMIT 1;`,
        [email],
      );
      user = result.rows[0];

      if (user) {
        const updated = await query(
          `UPDATE users
           SET google_id = $1, is_verified = TRUE, email_verified_at = COALESCE(email_verified_at, NOW())
           WHERE user_id = $2
           RETURNING ${AUTH_USER_COLUMNS};`,
          [googleId, user.user_id],
        );
        user = updated.rows[0];
      }
    }

    if (!user) {
      // Brand-new account. password_hash is NOT NULL with no default and
      // there's no OAuth-only account pattern yet, so store an unusable
      // random hash — nobody has (or needs) this password.
      isNewUser = true;
      const unusablePassword = await bcrypt.hash(crypto.randomBytes(32).toString("hex"), 10);
      const inserted = await query(
        `INSERT INTO users (email, password_hash, google_id, subscription_tier, is_verified, email_verified_at)
         VALUES ($1, $2, $3, 'free', TRUE, NOW())
         RETURNING ${AUTH_USER_COLUMNS};`,
        [email, unusablePassword, googleId],
      );
      user = inserted.rows[0];
    }

    if (user.is_active === false) {
      return res.status(403).json({ error: "Account is deactivated." });
    }

    try {
      await query("UPDATE users SET last_login_at = now() WHERE user_id = $1", [user.user_id]);
    } catch (_) {
      // Ignore — login should not fail because of this
    }

    const normalizedUser = mapAuthUser(user);
    const { accessToken, refreshToken } = await issueSessionTokens(normalizedUser);

    return res.json({
      accessToken,
      refreshToken,
      user: normalizedUser,
      isNewUser,
    });
  } catch (err) {
    if (err?.status) return res.status(err.status).json({ error: err.error });
    console.error("Google sign-in error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
}

/**
 * POST /auth/complete-profile
 */
export async function completeProfile(req, res) {
  try {
    const userId = req.user.user_id;
    const {
      preferredLanguage, gender, displayName,
      interests, dietaryRestrictions, foodPreferences, dislikedFoods, allergens,
      bio, profileImageUrl, dateOfBirth, coverImageUrl
    } = sanitizeProfilePayload(req.body);

    if (displayName && !isValidDisplayName(displayName)) {
      return res.status(400).json({ error: "Display name contains unsupported characters." });
    }
    if (bio && !isValidProfileBio(bio)) {
      return res.status(400).json({ error: "Bio contains unsupported characters." });
    }
    if (gender && !isAllowedGender(gender)) {
      return res.status(400).json({ error: "Select a valid gender option." });
    }
    // Accounts that signed up without a birthdate (e.g. Google) give it here.
    if (dateOfBirth) {
      const birthdateError = getBirthdateValidationError(dateOfBirth);
      if (birthdateError) {
        return res.status(400).json({ error: birthdateError });
      }
    }

    // Allergens and disliked foods must be real, clean food names — no
    // swear words or keyboard mashing (same check as pantry names). The
    // older foodPreferences field is cleaned quietly instead of rejected.
    let cleanAllergens = allergens;
    let resolvedDislikedFoods = dislikedFoods !== undefined ? dislikedFoods : foodPreferences;
    if (allergens != null || resolvedDislikedFoods != null) {
      const foodWords = await getFoodWords();
      if (allergens != null) {
        const checked = validateFoodList(allergens, foodWords, "allergens");
        if (checked.error) return res.status(400).json({ error: checked.error });
        cleanAllergens = checked.values;
      }
      if (dislikedFoods != null) {
        const checked = validateFoodList(dislikedFoods, foodWords, "disliked foods");
        if (checked.error) return res.status(400).json({ error: checked.error });
        resolvedDislikedFoods = checked.values;
      } else if (foodPreferences != null) {
        resolvedDislikedFoods = (Array.isArray(foodPreferences) ? foodPreferences : []).filter(
          (f) => !validateFoodList([f], foodWords).error,
        );
      }
    }

    await query(
      `UPDATE users
       SET preferred_language = COALESCE($2, preferred_language),
           gender = COALESCE($3, gender),
           address = address,
           display_name = COALESCE($4, display_name),
           interests = COALESCE($5::jsonb, interests),
           dietary_restrictions = COALESCE($6::jsonb, dietary_restrictions),
           disliked_foods = COALESCE($7::jsonb, disliked_foods),
           bio = COALESCE($8, bio),
           profile_image_url = COALESCE($9, profile_image_url),
           cover_image_url = COALESCE($12, cover_image_url),
           date_of_birth = COALESCE($10, date_of_birth),
           allergen_profile = COALESCE($11::jsonb, allergen_profile),
           profile_completed = true,
           updated_at = now()
       WHERE user_id = $1;`,
      [
        userId, preferredLanguage, gender, displayName,
        interests != null ? JSON.stringify(interests) : null,
        dietaryRestrictions != null ? JSON.stringify(dietaryRestrictions) : null,
        resolvedDislikedFoods != null ? JSON.stringify(resolvedDislikedFoods) : null,
        bio, profileImageUrl, dateOfBirth || null,
        cleanAllergens != null ? JSON.stringify(cleanAllergens) : null,
        coverImageUrl,
      ]
    );

    return res.json({ message: "Profile completed.", profile_completed: true });
  } catch (err) {
    console.error("Complete Profile error:", err);
    const handled = handleKnownAuthError(res, err);
    if (handled) return handled;
    return res.status(500).json({ error: "Internal server error." });
  }
}

/**
 * PATCH /auth/change-password
 */
export async function changePassword(req, res) {
  try {
    const currentPassword = String(req.body.currentPassword ?? "");
    const newPassword = String(req.body.newPassword ?? "");
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: "All fields are required." });
    }
    if (!isValidPassword(newPassword)) {
      return res.status(400).json({ error: getPasswordValidationErrors(newPassword)[0] });
    }

    const result = await query("SELECT password_hash FROM users WHERE user_id = $1", [req.user.user_id]);
    const match = await bcrypt.compare(currentPassword, result.rows[0].password_hash);
    // 400, not 401: the app treats 401 as "session expired".
    if (!match) return res.status(400).json({ error: "Incorrect current password." });

    const salt = await bcrypt.genSalt(10);
    const newHash = await bcrypt.hash(newPassword, salt);

    await query(
      "UPDATE users SET password_hash = $1, updated_at = now(), password_changed_at = now() WHERE user_id = $2",
      [newHash, req.user.user_id]
    );

    return res.json({ message: "Password updated." });
  } catch (err) {
    const handled = handleKnownAuthError(res, err);
    if (handled) return handled;
    return res.status(500).json({ error: "Internal server error." });
  }
}

/**
 * GET /auth/me
 */
export async function getMe(req, res) {
  try {
    const result = await query(
      `SELECT user_id, email, username, first_name, last_name, display_name,
              preferred_language, gender, address, interests, dietary_restrictions,
              disliked_foods, allergen_profile,
              CASE
                WHEN subscription_expires_at IS NOT NULL AND subscription_expires_at <= NOW()
                  THEN 'free'
                ELSE subscription_tier
              END AS subscription_tier,
              CASE
                WHEN subscription_expires_at > NOW() THEN subscription_expires_at
              END AS subscription_expires_at,
              bio, profile_image_url, cover_image_url, profile_completed, deletion_requested_at, created_at,
              is_verified, email_verified_at, TO_CHAR(date_of_birth, 'YYYY-MM-DD') AS date_of_birth,
              COALESCE((to_jsonb(users) ->> 'share_analytics')::boolean, TRUE) AS share_analytics
       FROM users WHERE user_id = $1;`,
      [req.user.user_id]
    );
    return res.json({ user: mapAuthUser(result.rows[0]) });
  } catch (err) {
    return res.status(500).json({ error: "Internal server error." });
  }
}

/**
 * PATCH /auth/privacy  { shareAnalytics: boolean }
 * Settings → Privacy. Turning analytics off also removes the user's past
 * daily-activity records. Nothing else in the app changes either way.
 */
export async function updatePrivacySettings(req, res) {
  try {
    const { shareAnalytics } = req.body ?? {};
    if (typeof shareAnalytics !== "boolean") {
      return res.status(400).json({ error: "shareAnalytics must be true or false." });
    }
    const userId = req.user.user_id;
    await query(`UPDATE users SET share_analytics = $1 WHERE user_id = $2`, [shareAnalytics, userId]);
    if (!shareAnalytics) {
      await query(`DELETE FROM daily_active_users WHERE user_id = $1`, [userId]).catch(() => {});
    }
    resetDailyActiveTracking(userId);
    return res.json({ shareAnalytics });
  } catch (err) {
    console.error("Update privacy settings error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
}

/**
 * DELETE /auth/account
 */
export async function deleteAccount(req, res) {
  const client = await pool.connect();
  try {
    const userId = req.user.user_id;
    const { reason, feedback, password } = req.body;

    if (!password) {
      return res.status(400).json({ error: "Password is required to delete your account." });
    }

    const userResult = await client.query("SELECT password_hash FROM users WHERE user_id = $1", [userId]);
    const passwordHash = userResult.rows[0]?.password_hash;
    const passwordMatches = passwordHash && await bcrypt.compare(password, passwordHash);
    if (!passwordMatches) {
      // 400, not 401: the app treats 401 as "session expired".
      return res.status(400).json({ error: "Incorrect password." });
    }

    await client.query("BEGIN");

    // 1. Update users table timestamp
    await client.query(
      "UPDATE users SET deletion_requested_at = timezone('Asia/Manila', now()) WHERE user_id = $1",
      [userId]
    );

    // 2. Insert into account_deletions table (Scheduled for 30 days)
    await client.query(
      `INSERT INTO account_deletions (user_id, reason, feedback, requested_at, scheduled_for, status)
       VALUES ($1, $2, $3, timezone('Asia/Manila', now()), timezone('Asia/Manila', now()) + INTERVAL '30 days', 'pending')`,
      [userId, reason || null, feedback || null]
    );

    await client.query("COMMIT");

    // Notify the user that their deletion request was received
    createNotification({
      userId,
      type: NotificationType.DELETION_UPDATE,
      title: "Deletion Request Received",
      message: `Update on your account deletion request. Your account will be permanently deleted in 30 days unless you cancel this request. Requested at ${formatPhilippineTimestamp(new Date())}.`,
      data: {
        scheduled_for: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
        requested_at: formatPhilippineTimestamp(new Date()),
      },
    }).catch((err) => console.error("Account deletion notification error:", err));

    return res.json({ message: "Deletion request submitted successfully." });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Deletion Error:", err);
    return res.status(500).json({ error: "Internal server error." });
  } finally {
    client.release();
  }
}

/**
 * Finalizes account deletions whose 30-day grace period has elapsed.
 * Hard-deletes the user's private data (pantry, grocery lists, meal plans) and
 * revokes sessions, then soft-deletes + scrubs PII on the user row itself
 * (keeping the row so existing posts/comments/likes made by the user don't
 * break for other users) and frees the email address for reuse.
 */
let isFinalizingDeletions = false;

export async function finalizeScheduledDeletions() {
  if (isFinalizingDeletions) return;
  isFinalizingDeletions = true;
  try {
    const due = await query(
      `SELECT id, user_id FROM account_deletions WHERE status = 'pending' AND scheduled_for <= now()`
    );

    for (const row of due.rows) {
      // Saved Ino chats — outside the transaction so a missing table (if
      // its migration hasn't run) can't block the rest of the deletion.
      await query(`DELETE FROM ino_chat_messages WHERE user_id = $1`, [row.user_id]).catch((err) =>
        console.error("Deleting Ino chats failed:", err.message),
      );
      await query(`DELETE FROM post_views WHERE user_id = $1`, [row.user_id]).catch((err) =>
        console.error("Deleting feed view history failed:", err.message),
      );

      const client = await pool.connect();
      const userId = row.user_id;
      try {
        await client.query("BEGIN");

        await client.query(`DELETE FROM user_pantry WHERE user_id = $1`, [userId]);
        await client.query(`DELETE FROM grocery_lists WHERE user_id = $1`, [userId]);
        await client.query(
          `DELETE FROM meal_plan_items WHERE group_id IN (SELECT group_id FROM meal_plan_groups WHERE user_id = $1)`,
          [userId]
        );
        await client.query(`DELETE FROM meal_plan_groups WHERE user_id = $1`, [userId]);
        await client.query(`DELETE FROM refresh_tokens WHERE user_id = $1`, [userId]);

        await client.query(
          `UPDATE users SET
             deleted_at = now(),
             is_active = false,
             email = $2,
             password_hash = 'DELETED',
             username = NULL,
             first_name = NULL,
             last_name = NULL,
             display_name = 'Deleted User',
             bio = NULL,
             profile_image_url = NULL,
             cover_image_url = NULL,
             interests = '[]'::jsonb,
             dietary_restrictions = '[]'::jsonb,
             disliked_foods = '[]'::jsonb,
             allergen_profile = '[]'::jsonb,
             date_of_birth = NULL,
             address = NULL,
             gender = NULL,
             preferred_language = NULL
           WHERE user_id = $1`,
          [userId, `deleted-${userId}@hain.invalid`]
        );

        await client.query(
          `UPDATE account_deletions SET status = 'completed', completed_at = now() WHERE id = $1`,
          [row.id]
        );

        await client.query("COMMIT");
      } catch (err) {
        await client.query("ROLLBACK");
        console.error(`Failed to finalize account deletion for user ${userId}:`, err);
      } finally {
        client.release();
      }
    }
  } catch (err) {
    console.error("finalizeScheduledDeletions error:", err);
  } finally {
    isFinalizingDeletions = false;
  }
}

/**
 * POST /auth/cancel-deletion
 */
export async function cancelDeletion(req, res) {
  const client = await pool.connect();
  try {
    const userId = req.user.user_id;

    await client.query("BEGIN");

    // 1. Clear deletion timestamp in users table
    await client.query(
      "UPDATE users SET deletion_requested_at = NULL WHERE user_id = $1",
      [userId]
    );

    // 2. Update status in account_deletions table
    await client.query(
      `UPDATE account_deletions
       SET status = 'cancelled', completed_at = timezone('Asia/Manila', now())
       WHERE user_id = $1 AND status = 'pending'`,
      [userId]
    );

    await client.query("COMMIT");
    createNotification({
      userId,
      type: NotificationType.DELETION_UPDATE,
      title: "Deletion Request Cancelled",
      message: `Update on your account deletion request. Your deletion request has been cancelled. Cancelled at ${formatPhilippineTimestamp(new Date())}.`,
      data: {
        status: "cancelled",
        cancelled_at: formatPhilippineTimestamp(new Date()),
      },
    }).catch((err) => console.error("Cancel deletion notification error:", err));

    return res.json({ message: "Deletion cancelled successfully." });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Cancel Deletion Error:", err);
    return res.status(500).json({ error: "Internal server error." });
  } finally {
    client.release();
  }
}

export async function verifyEmail(req, res) {
  const client = await pool.connect();
  try {
    const code = sanitizeText(req.body.code);

    if (!/^\d{6}$/.test(code)) {
      return res.status(400).json({ error: "Enter the 6-digit verification code." });
    }

    await client.query("BEGIN");

    const userResult = await client.query(
      `SELECT is_verified FROM users WHERE user_id = $1 LIMIT 1`,
      [req.user.user_id],
    );

    if (userResult.rowCount === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "User not found." });
    }

    if (userResult.rows[0].is_verified) {
      const me = await client.query(
        `SELECT user_id, email, username, first_name, last_name, display_name,
                preferred_language, gender, address, interests, dietary_restrictions, food_preferences,
                bio, profile_image_url, cover_image_url, subscription_tier, profile_completed, deletion_requested_at, created_at, is_verified, email_verified_at, TO_CHAR(date_of_birth, 'YYYY-MM-DD') AS date_of_birth
         FROM users WHERE user_id = $1`,
        [req.user.user_id],
      );
      await client.query("COMMIT");
      return res.json({ message: "Email already verified.", user: mapAuthUser(me.rows[0]) });
    }

    const verification = await client.query(
      `SELECT id, code_hash, expires_at
       FROM email_verification_codes
       WHERE user_id = $1 AND consumed_at IS NULL
       ORDER BY created_at DESC
       LIMIT 1`,
      [req.user.user_id],
    );

    if (verification.rowCount === 0) {
      await client.query("ROLLBACK");
      return res.status(400).json({ error: "No verification code found. Request a new code." });
    }

    const record = verification.rows[0];
    if (new Date(record.expires_at).getTime() < Date.now()) {
      await client.query("ROLLBACK");
      return res.status(400).json({ error: "Verification code has expired. Request a new code." });
    }

    if (record.code_hash !== hashVerificationCode(code)) {
      await client.query("ROLLBACK");
      return res.status(400).json({ error: "Incorrect verification code." });
    }

    await client.query(
      `UPDATE email_verification_codes
       SET consumed_at = NOW()
       WHERE id = $1`,
      [record.id],
    );

    await client.query(
      `UPDATE users
       SET is_verified = TRUE,
           email_verified_at = NOW(),
           updated_at = NOW()
       WHERE user_id = $1`,
      [req.user.user_id],
    );

    const me = await client.query(
      `SELECT user_id, email, username, first_name, last_name, display_name,
              preferred_language, gender, address, interests, dietary_restrictions, food_preferences,
              bio, profile_image_url, cover_image_url, subscription_tier, profile_completed, deletion_requested_at, created_at, is_verified, email_verified_at, TO_CHAR(date_of_birth, 'YYYY-MM-DD') AS date_of_birth
       FROM users WHERE user_id = $1`,
      [req.user.user_id],
    );

    await client.query("COMMIT");
    return res.json({ message: "Email verified successfully.", user: mapAuthUser(me.rows[0]) });
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch (_) {
      // Ignore rollback errors after an aborted transaction.
    }
    console.error("Verify email error:", err);
    return res.status(500).json({ error: "Internal server error." });
  } finally {
    client.release();
  }
}

export async function resendVerification(req, res) {
  try {
    const result = await query(
      `SELECT user_id, email, is_verified FROM users WHERE user_id = $1 LIMIT 1`,
      [req.user.user_id],
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: "User not found." });
    }

    const user = result.rows[0];
    if (user.is_verified) {
      return res.status(400).json({ error: "Email is already verified." });
    }

    const verificationResult = await issueVerificationCode(user.user_id, user.email);
    if (!verificationResult?.delivered) {
      return res.status(503).json({ error: "Email service is unavailable right now. Please try again later." });
    }
    return res.json({
      message: "Verification code sent to your email.",
      verificationExpiresAt: verificationResult.expiresAt,
    });
  } catch (err) {
    return res.status(500).json({ error: "Internal server error." });
  }
}

export async function forgotPassword(req, res) {
  try {
    const email = normalizeEmail(req.body.email);

    if (!email || !isValidEmail(email)) {
      return res.status(400).json({ error: "Enter a valid email address." });
    }

    const result = await query(
      `SELECT user_id, email
       FROM users
       WHERE email = $1 AND deleted_at IS NULL
       LIMIT 1`,
      [email],
    );

    if (result.rowCount > 0) {
      const user = result.rows[0];
      const resetResult = await issuePasswordResetCode(user.user_id, user.email);
      if (!resetResult?.delivered) {
        return res.status(503).json({ error: "Email service is unavailable right now. Please try again later." });
      }

      return res.json({
        message: "Password reset code sent to your email.",
      });
    }

    return res.json({
      message: "If an account exists for that email, a password reset code has been sent.",
    });
  } catch (err) {
    return res.status(500).json({ error: "Internal server error." });
  }
}

export async function refresh(req, res) {
  try {
    const refreshToken = sanitizeText(req.body.refreshToken);

    if (!refreshToken) {
      return res.status(401).json({ error: "Refresh token is required." });
    }

    const result = await query(
      `SELECT rt.id, rt.user_id, rt.expires_at, u.email, u.is_active, u.account_status, u.banned_at, u.suspended_at
       FROM refresh_tokens rt
       JOIN users u ON u.user_id = rt.user_id
       WHERE rt.token_hash = $1
         AND rt.revoked_at IS NULL
         AND u.deleted_at IS NULL
       LIMIT 1`,
      [hashRefreshToken(refreshToken)],
    );

    if (result.rowCount === 0) {
      return res.status(401).json({ error: "Invalid refresh token." });
    }

    const record = result.rows[0];
    
    // Check if refresh token has expired
    if (new Date(record.expires_at).getTime() < Date.now()) {
      await query(`UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = $1`, [record.id]);
      return res.status(401).json({ error: "Refresh token has expired." });
    }

    // Check account status before refreshing
    if (record.is_active === false) {
      // Revoke all refresh tokens for this account
      await query(
        `UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`,
        [record.user_id]
      );
      return res.status(403).json({ error: "Account is deactivated." });
    }

    if (record.account_status === "banned") {
      // Revoke all refresh tokens for this banned account
      await query(
        `UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`,
        [record.user_id]
      );
      return res.status(403).json({
        error: "Account is banned.",
        bannedAt: record.banned_at,
      });
    }

    if (record.account_status === "suspended") {
      // Revoke all refresh tokens for this suspended account
      await query(
        `UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`,
        [record.user_id]
      );
      return res.status(403).json({
        error: "Account is suspended.",
        suspendedAt: record.suspended_at,
      });
    }

    // Keep the same refresh token and extend it. Rotating it here logged
    // phones out whenever the reply was lost on a weak connection: the server
    // had already revoked the old token the phone was still holding.
    await query(
      `UPDATE refresh_tokens
       SET last_used_at = NOW(),
           expires_at = NOW() + ($2 * INTERVAL '1 day')
       WHERE id = $1`,
      [record.id, REFRESH_TOKEN_EXPIRES_IN_DAYS],
    );

    const accessToken = signAccessToken({
      user_id: record.user_id,
      email: record.email,
    });

    return res.json({ accessToken, refreshToken });
  } catch (err) {
    console.error("[POST /auth/refresh] Error:", err.message);
    return res.status(500).json({ error: "Internal server error." });
  }
}

export async function logout(req, res) {
  try {
    const refreshToken = sanitizeText(req.body.refreshToken);

    if (refreshToken) {
      await query(
        `UPDATE refresh_tokens
         SET revoked_at = NOW(), last_used_at = NOW()
         WHERE token_hash = $1 AND revoked_at IS NULL`,
        [hashRefreshToken(refreshToken)],
      );
    }

    return res.json({ message: "Logged out." });
  } catch (err) {
    return res.status(500).json({ error: "Internal server error." });
  }
}

export async function resetPassword(req, res) {
  try {
    const email = normalizeEmail(req.body.email);
    const code = sanitizeText(req.body.code);
    const newPassword = String(req.body.newPassword ?? "");

    if (!email || !isValidEmail(email)) {
      return res.status(400).json({ error: "Enter a valid email address." });
    }
    if (!/^\d{6}$/.test(code)) {
      return res.status(400).json({ error: "Enter the 6-digit reset code." });
    }
    if (!isValidPassword(newPassword)) {
      return res.status(400).json({ error: getPasswordValidationErrors(newPassword)[0] });
    }

    const userResult = await query(
      `SELECT user_id
       FROM users
       WHERE email = $1 AND deleted_at IS NULL
       LIMIT 1`,
      [email],
    );

    if (userResult.rowCount === 0) {
      return res.status(400).json({ error: "Invalid email or reset code." });
    }

    const userId = userResult.rows[0].user_id;
    const resetResult = await query(
      `SELECT id, code_hash, expires_at
       FROM password_reset_codes
       WHERE user_id = $1 AND consumed_at IS NULL
       ORDER BY created_at DESC
       LIMIT 1`,
      [userId],
    );

    if (resetResult.rowCount === 0) {
      return res.status(400).json({ error: "No reset request found. Request a new code." });
    }

    const record = resetResult.rows[0];
    if (new Date(record.expires_at).getTime() < Date.now()) {
      return res.status(400).json({ error: "Reset code has expired. Request a new code." });
    }
    if (record.code_hash !== hashVerificationCode(code)) {
      return res.status(400).json({ error: "Invalid email or reset code." });
    }

    const salt = await bcrypt.genSalt(10);
    const newHash = await bcrypt.hash(newPassword, salt);

    await query(
      `UPDATE password_reset_codes
       SET consumed_at = NOW()
       WHERE id = $1`,
      [record.id],
    );

    await query(
      `UPDATE users
       SET password_hash = $1,
           password_changed_at = NOW(),
           updated_at = NOW()
       WHERE user_id = $2`,
      [newHash, userId],
    );

    await query(
      `UPDATE refresh_tokens
       SET revoked_at = NOW(), last_used_at = NOW()
       WHERE user_id = $1 AND revoked_at IS NULL`,
      [userId],
    );

    return res.json({ message: "Password reset successfully." });
  } catch (err) {
    const handled = handleKnownAuthError(res, err);
    if (handled) return handled;
    return res.status(500).json({ error: "Internal server error." });
  }
}

/**
 * GET /auth/limits — return the current user's tier, limits, and live usage counts.
 * The mobile app uses this to show upgrade prompts and usage indicators.
 */
export async function getLimits(req, res) {
  try {
    const userId = req.user.user_id;
    const tier = await getUserTier(userId);
    const limits = getSubscriptionLimits(tier);

    const [
      pantryCount,
      bookmarkCount,
      aiSuggestionsThisWeek,
      cookingAssistantThisWeek,
      cookingAssistantToday,
      aiMealPlansThisWeek,
      uniqueRecipesCooked,
    ] = await Promise.all([
      query(`SELECT COUNT(*) AS count FROM user_pantry WHERE user_id = $1`, [userId]),
      query(`SELECT COUNT(*) AS count FROM post_bookmarks WHERE user_id = $1`, [userId]),
      getWeeklyUsageCount(userId, "ai_suggestions"),
      getWeeklyUsageCount(userId, "cooking_assistant"),
      getDailyUsageCount(userId, "cooking_assistant"),
      getWeeklyUsageCount(userId, "ai_meal_plan"),
      getDistinctUsageCount(userId, "cook_instruction"),
    ]);

    // Helper: turn Infinity into null for JSON serialisation
    const cap = (v) => (v === Infinity ? null : v);

    return res.json({
      tier,
      limits: {
        show_ads:                      limits.show_ads,
        pantry_items:                  cap(limits.pantry_items),
        ai_suggestions_per_week:       cap(limits.ai_suggestions_per_week),
        recipe_search_results:         cap(limits.recipe_search_results),
        cooking_instruction_recipes:   cap(limits.cooking_instruction_recipes),
        substitutions_per_recipe:      cap(limits.substitutions_per_recipe),
        grocery_items:                 cap(limits.grocery_items),
        grocery_folders:               cap(limits.grocery_folders),
        cooking_assistant_per_week:    cap(limits.cooking_assistant_per_week),
        cooking_assistant_per_day:     cap(limits.cooking_assistant_per_day),
        ai_meal_plans_per_week:        cap(limits.ai_meal_plans_per_week),
        meal_slot_dishes:              cap(limits.meal_slot_dishes),
        food_log_entries_per_day:      cap(limits.food_log_entries_per_day),
        bookmarks:                     cap(limits.bookmarks),
        bookmark_folders:              cap(limits.bookmark_folders),
      },
      usage: {
        pantry_items:               parseInt(pantryCount.rows[0]?.count || "0"),
        ai_suggestions_this_week:   aiSuggestionsThisWeek,
        cooking_assistant_this_week: cookingAssistantThisWeek,
        cooking_assistant_today:     cookingAssistantToday,
        ai_meal_plans_this_week:    aiMealPlansThisWeek,
        unique_recipes_cooked:      uniqueRecipesCooked,
        bookmarks:                  parseInt(bookmarkCount.rows[0]?.count || "0"),
      },
    });
  } catch (err) {
    console.error("GET /auth/limits error:", err);
    return res.status(500).json({ error: "Failed to fetch limits." });
  }
}
