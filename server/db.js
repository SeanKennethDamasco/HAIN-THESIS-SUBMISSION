import pg from "pg";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, ".env") });

// Force TIMESTAMP WITHOUT TIME ZONE (OID 1114) to be parsed as UTC.
// Without this, pg interprets bare timestamps as local server time,
// causing an 8-hour offset when the server runs in Asia/Manila (UTC+8).
pg.types.setTypeParser(1114, (str) => new Date(str + "Z"));

const { Pool } = pg;

const pool = new Pool({
  connectionString: (() => { try { const u = new URL(process.env.DATABASE_URL); u.searchParams.delete("sslmode"); return u.toString(); } catch { return process.env.DATABASE_URL; } })(),
  // Connection pool optimization
  max: 10,                    // Maximum connections in pool
  idleTimeoutMillis: 30000,   // Close idle connections after 30s
  connectionTimeoutMillis: 30000, // Timeout for new connections (Neon cold start can take ~10-20s)
  // SSL required for Neon
  ssl: { rejectUnauthorized: false },
});

// Handle pool errors to prevent crashes
pool.on('error', (err) => {
  console.error('Unexpected database pool error:', err.message);
  // Don't exit - the pool will attempt to reconnect
});

// Warm up connection pool on startup
pool.connect().then(client => {
  console.log('Database pool connected');
  client.release();
}).catch(err => {
  console.error('Database connection error:', err.message);
});

// Track daily active users — fire-and-forget, never throws
export async function trackDailyActiveUser(userId) {
  try {
    await pool.query(
      `INSERT INTO daily_active_users (user_id, activity_date)
       VALUES ($1, CURRENT_DATE)
       ON CONFLICT (user_id, activity_date) DO NOTHING`,
      [userId]
    );
  } catch (_) {
    // Non-fatal — DAU tracking should never break a request
  }
}

// Simple helper for queries with retry logic
export async function query(text, params, retries = 2) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await pool.query(text, params);
      return res;
    } catch (err) {
      if (attempt === retries) throw err;
      // Wait before retry on connection errors
      if (err.code === 'ECONNRESET' || err.message.includes('Connection terminated')) {
        console.log(`Database query failed, retrying (${attempt}/${retries})...`);
        await new Promise(r => setTimeout(r, 500));
      } else {
        throw err;
      }
    }
  }
}

export default pool;
