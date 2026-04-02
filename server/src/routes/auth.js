import express from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import dotenv from "dotenv";
import pool, { query } from "../../db.js";
import { authMiddleware } from "../middleware/auth.js";

dotenv.config();

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET;
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || "7d";

// Ensure last_login_at column exists (safe to run every startup)
(async () => {
  try {
    await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ`);
  } catch (err) {
    // Non-fatal — column may already exist or table not ready yet
  }
})();

/**
 * Helper: generate username from email (unique)
 */
async function generateUsernameFromEmail(email) {
  const base = email.split("@")[0].replace(/[^a-zA-Z0-9]/g, "");
  let username = base || "user";
  let suffix = 1;

  while (true) {
    const existing = await query(
      "SELECT 1 FROM users WHERE username = $1 LIMIT 1",
      [username],
    );

    if (existing.rowCount === 0) return username;

    username = `${base}${suffix}`;
    suffix++;
  }
}

/**
 * Helper: split full name into first_name and last_name
 */
function splitFullName(fullName) {
  const parts = fullName.trim().split(" ");
  const first_name = parts[0];
  const last_name = parts.length > 1 ? parts.slice(1).join(" ") : null;
  return { first_name, last_name };
}

/**
 * POST /auth/signup
 * Body: { fullName, email, password, dateOfBirth }
 */
router.post("/signup", async (req, res) => {
  try {
    const { fullName, email, password, dateOfBirth } = req.body;

    if (!fullName || !email || !password) {
      return res.status(400).json({
        error: "fullName, email, and password are required.",
      });
    }

    // Check if email is already used
    const existingEmail = await query(
      "SELECT user_id FROM users WHERE email = $1",
      [email],
    );
    if (existingEmail.rowCount > 0) {
      return res.status(409).json({ error: "Email is already registered." });
    }

    // Hash password
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    // Generate unique username + split name
    const username = await generateUsernameFromEmail(email);
    const { first_name, last_name } = splitFullName(fullName);

    // Insert user
    const insertQuery = `
      INSERT INTO users (
        email,
        password_hash,
        username,
        first_name,
        last_name,
        date_of_birth
      )
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING user_id, email, username, first_name, last_name,
                subscription_tier, preferred_language, profile_completed, created_at;
    `;

    const values = [
      email,
      passwordHash,
      username,
      first_name,
      last_name,
      dateOfBirth, // format: 'YYYY-MM-DD'
    ];

    const result = await query(insertQuery, values);
    const user = result.rows[0];

    // Generate JWT
    const token = jwt.sign(
      { user_id: user.user_id, email: user.email },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES_IN },
    );

    return res.status(201).json({
      token,
      user,
    });
  } catch (err) {
    console.error("Signup error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * POST /auth/login
 * Body: { email, password }
 */
router.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res
        .status(400)
        .json({ error: "Email and password are required." });
    }

    const userQuery = `
      SELECT user_id,
             email,
             password_hash,
             username,
             first_name,
             last_name,
             is_active,
             profile_completed
      FROM users
      WHERE email = $1 AND deleted_at IS NULL
      LIMIT 1;
    `;

    const result = await query(userQuery, [email]);

    if (result.rowCount === 0) {
      return res.status(401).json({ error: "Invalid email or password." });
    }

    const user = result.rows[0];

    if (!user.is_active) {
      return res.status(403).json({ error: "Account is deactivated." });
    }

    // Compare password
    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) {
      return res.status(401).json({ error: "Invalid email or password." });
    }

    // Update last_login_at (non-fatal if column missing)
    try {
      await query("UPDATE users SET last_login_at = now() WHERE user_id = $1", [
        user.user_id,
      ]);
    } catch (_) {
      // Ignore — login should not fail because of this
    }

    // Generate token
    const token = jwt.sign(
      { user_id: user.user_id, email: user.email },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES_IN },
    );

    delete user.password_hash;

    return res.json({
      token,
      user,
    });
  } catch (err) {
    console.error("Login error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * POST /auth/complete-profile
 * Header: Authorization: Bearer <token>
 * Body example:
 * {
 *   "preferredLanguage": "en",
 *   "gender": "male",
 *   "address": "Quezon City, Philippines",
 *   "displayName": "Ryan",
 *   "interests": ["filipino_cuisine", "healthy_eating", "meal_prep"],
 *   "foodPreferences": ["pescatarian", "halal"],
 *   "bio": "Home cook, food enthusiast",
 *   "profileImageUrl": "https://..."
 * }
 */
router.post("/complete-profile", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;
    const {
      preferredLanguage,
      gender,
      address,
      displayName,
      interests,
      foodPreferences,
      bio,
      profileImageUrl,
      dateOfBirth,
    } = req.body;

    await query(
      `
      UPDATE users
      SET
        preferred_language = COALESCE($2, preferred_language),
        gender = COALESCE($3, gender),
        address = COALESCE($4, address),
        display_name = COALESCE($5, display_name),
        interests = COALESCE($6::jsonb, interests),
        food_preferences = COALESCE($7::jsonb, food_preferences),
        bio = COALESCE($8, bio),
        profile_image_url = COALESCE($9, profile_image_url),
        date_of_birth = COALESCE($10, date_of_birth),
        profile_completed = true,
        updated_at = now()
      WHERE user_id = $1;
      `,
      [
        userId,
        preferredLanguage,
        gender,
        address,
        displayName,
        JSON.stringify(interests || []),
        JSON.stringify(foodPreferences || []),
        bio,
        profileImageUrl,
        dateOfBirth || null,
      ],
    );

    return res.json({ message: "Profile completed.", profile_completed: true });
  } catch (err) {
    console.error("complete-profile error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * PATCH /auth/change-password
 * Header: Authorization: Bearer <token>
 * Body: { currentPassword, newPassword }
 */
router.patch("/change-password", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: "currentPassword and newPassword are required." });
    }

    if (newPassword.length < 8 || newPassword.length > 20) {
      return res.status(400).json({ error: "Password must be 8–20 characters." });
    }

    // Fetch current hash
    const result = await query(
      "SELECT password_hash FROM users WHERE user_id = $1",
      [userId],
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ error: "User not found." });
    }

    const match = await bcrypt.compare(currentPassword, result.rows[0].password_hash);
    if (!match) {
      return res.status(401).json({ error: "Current password is incorrect." });
    }

    const salt = await bcrypt.genSalt(10);
    const newHash = await bcrypt.hash(newPassword, salt);

    await query(
      "UPDATE users SET password_hash = $1, updated_at = now() WHERE user_id = $2",
      [newHash, userId],
    );

    return res.json({ message: "Password changed successfully." });
  } catch (err) {
    console.error("change-password error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * GET /auth/me
 * Header: Authorization: Bearer <token>
 * Returns user profile
 */
router.get("/me", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;

    const result = await query(
      `
      SELECT user_id,
             email,
             username,
             first_name,
             last_name,
             display_name,
             preferred_language,
             gender,
             address,
             interests,
             food_preferences,
             bio,
             profile_image_url,
             subscription_tier,
             profile_completed,
             created_at
      FROM users
      WHERE user_id = $1;
      `,
      [userId],
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: "User not found." });
    }

    return res.json({ user: result.rows[0] });
  } catch (err) {
    console.error("me endpoint error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

export default router;
